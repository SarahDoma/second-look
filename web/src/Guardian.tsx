import { useEffect, useRef, useState } from "react";
import type { Keypair } from "@stellar/stellar-sdk";
import { formatXlm } from "./amount";
import { fund, submit } from "./chain";
import { createAccount, loadAccount, short } from "./store";
import { totalWait } from "./Owner";
import { Address, CopyButton, formatWait, NoticeBar, useNow, useTask, useVault, WaitingItem } from "./ui";

/** A guardian who isn't watching a vault yet: give them an address to share. */
export function GuardianInvite() {
  const [account, setAccount] = useState(() => loadAccount("guardian"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const pair = createAccount("guardian");
      await fund(pair.publicKey());
      setAccount(pair);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const link = account && `${location.origin}${location.pathname}#/start/${account.publicKey()}`;
  return (
    <section className="band field">
      <h1>Look out for someone</h1>
      <p className="lead">
        As a guardian, you can stop a payment while it's waiting. You can never take or move the money.
      </p>
      {link ? (
        <>
          <p>
            Send this link to the person you're protecting. Once they open their vault, they'll send you a
            link back to watch it.
          </p>
          <p className="address">{account.publicKey()}</p>
          <div className="actions">
            <CopyButton text={link}>Copy invite link</CopyButton>
          </div>
        </>
      ) : (
        <button className="primary" disabled={busy} onClick={create}>
          {busy ? "Setting up…" : "Become a guardian"}
        </button>
      )}
      {error && (
        <p className="notice bad" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function Guardian({ owner }: { owner: string }) {
  const [account] = useState<Keypair | null>(() => loadAccount("guardian"));
  const { vault, pending, offline, refresh } = useVault(owner);
  const task = useTask(refresh);
  const now = useNow();
  const alerts = useAlerts(pending.map((p) => String(p.id)));

  if (vault === undefined) {
    return (
      <p className="band" role="status">
        {offline ? "Couldn't reach the Stellar network. Trying again…" : "Loading the vault…"}
      </p>
    );
  }
  if (vault === null) return <p className="band">There's no vault at {short(owner)}.</p>;

  const isGuardian = account !== null && vault.guardian === account.publicKey();
  const wait = Number(vault.delay);
  const count = pending.length;

  return (
    <>
      <section className={count > 0 ? "band field alert" : "band field"}>
        <p>
          Watching vault <Address value={owner} />, which holds {formatXlm(vault.balance)} XLM
        </p>
        <h1>{count === 0 ? "Nothing needs a second look" : count === 1 ? "1 thing needs a second look" : `${count} things need a second look`}</h1>
        <p>
          {count === 0
            ? "This page checks every few seconds while it's open."
            : "Call them before you decide. Ask who the payment is for, and whether someone is rushing them."}
        </p>
        {alerts.canAsk && <button onClick={alerts.ask}>Turn on alerts</button>}
      </section>
      <NoticeBar notice={task.notice} dismiss={task.dismiss} />
      {offline && (
        <p className="band" role="alert">
          Couldn't reach the Stellar network, so this may be out of date. Trying again…
        </p>
      )}
      {!isGuardian && (
        <p className="band">
          This browser can watch but can't stop anything, because it isn't this vault's guardian.
        </p>
      )}
      {count > 0 && (
        <ul className="band plain narrow">
          {pending.map((item) => (
            <WaitingItem key={String(item.id)} item={item} now={now} wait={totalWait(item, wait)}>
              {(ready) =>
                item.action.tag === "SetGuardian" ? (
                  <p>
                    <b>You can't stop this one.</b> If they didn't mean to do it, they can stop it themselves.
                  </p>
                ) : (
                  isGuardian && (
                    <>
                      <button
                        className="stop big"
                        disabled={task.busy !== null}
                        onClick={() =>
                          task.run(
                            `stop${item.id}`,
                            () => submit(account, (c) => c.cancel({ caller: account.publicKey(), id: item.id })),
                            item.action.tag === "Pay" ? "Stopped. The money is back in their vault." : "Stopped. Nothing has changed.",
                          )
                        }
                      >
                        {task.busy === `stop${item.id}` ? "Stopping…" : item.action.tag === "Pay" ? "Stop this payment" : "Stop this change"}
                      </button>
                      {ready && <p>The wait is over, so this could go through at any moment.</p>}
                    </>
                  )
                )
              }
            </WaitingItem>
          ))}
        </ul>
      )}
      <section className="band">
        <p>
          New payments wait {formatWait(wait)}. If you think it's fine, do nothing and it can go ahead after
          the wait.
        </p>
      </section>
    </>
  );
}

/** Put new items in the tab title, and in a system notification if allowed. */
function useAlerts(ids: string[]) {
  const supported = "Notification" in window;
  const [permission, setPermission] = useState(supported ? Notification.permission : "denied");
  const seen = useRef(new Set<string>());
  const key = ids.join();

  useEffect(() => {
    const current = key ? key.split(",") : [];
    const fresh = current.filter((id) => !seen.current.has(id));
    for (const id of fresh) seen.current.add(id);
    document.title = current.length ? `(${current.length}) Second Look needed` : "Second Look";
    if (fresh.length && permission === "granted") {
      try {
        new Notification("Second Look", { body: "Something is waiting for your second look." });
      } catch {
        // Some phones only allow notifications from a service worker. The title still changes.
      }
    }
  }, [key, permission]);
  useEffect(() => () => void (document.title = "Second Look"), []);

  return {
    canAsk: permission === "default",
    ask: async () => setPermission(await Notification.requestPermission()),
  };
}
