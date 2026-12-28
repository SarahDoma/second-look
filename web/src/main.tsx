import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Keypair } from "@stellar/stellar-sdk";
import { CONTRACT_ID, EXPLORER_URL } from "./chain";
import { Logo } from "./art";
import { Guardian, GuardianInvite } from "./Guardian";
import { Owner } from "./Owner";
import { Start } from "./Start";
import { clearVault, isAddress, loadAccount } from "./store";
import { useVault } from "./ui";
import "./style.css";

/** Routes: `#/` owner, `#/start/<guardian>` invite, `#/guard/<owner>` guardian. */
function useRoute(): [string, string] {
  const parse = (): [string, string] => {
    const [, page = "", address = ""] = location.hash.split("/");
    return [page, isAddress(address) ? address : ""];
  };
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const update = () => setRoute(parse());
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return route;
}

function Home({
  account,
  invitedBy,
  onOpened,
}: {
  account: Keypair;
  invitedBy: string;
  onOpened: () => void;
}) {
  const state = useVault(account.publicKey());
  const { vault, offline } = state;
  if (vault === undefined) {
    return (
      <p className="band" role="status">
        {offline ? "Couldn't reach the Stellar network. Trying again…" : "Loading your vault…"}
      </p>
    );
  }
  if (vault === null) return <Start invitedBy={invitedBy} onOpened={onOpened} />;
  return (
    <>
      {offline && (
        <p className="band" role="alert">
          Couldn't reach the Stellar network, so this may be out of date. Trying again…
        </p>
      )}
      <Owner account={account} state={{ ...state, vault }} />
    </>
  );
}

function App() {
  const [page, address] = useRoute();
  const [account, setAccount] = useState(() => loadAccount("owner"));
  const opened = () => {
    setAccount(loadAccount("owner"));
    location.hash = "#/";
  };
  const invitedBy = page === "start" ? address : "";

  return (
    <>
      <header className="band top">
        <a href="#/">
          <Logo /> Second Look
        </a>
        <span>Test money only</span>
      </header>
      <main>
        {page === "guard" ? (
          address ? (
            <Guardian key={address} owner={address} />
          ) : (
            <GuardianInvite />
          )
        ) : account ? (
          <Home key={account.publicKey()} account={account} invitedBy={invitedBy} onOpened={opened} />
        ) : (
          <Start invitedBy={invitedBy} onOpened={opened} />
        )}
      </main>
      <footer className="band">
        <a href={`${EXPLORER_URL}/contract/${CONTRACT_ID}`} target="_blank" rel="noreferrer">
          See the contract on Stellar
        </a>
        {account && page !== "guard" && (
          <button
            className="quiet"
            onClick={() => {
              if (
                !confirm(
                  "Forget this vault? This browser holds the only key to it, so you won't be able to open it again.",
                )
              )
                return;
              clearVault();
              setAccount(null);
            }}
          >
            Forget this vault and start over
          </button>
        )}
      </footer>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
