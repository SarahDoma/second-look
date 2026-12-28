import { useEffect, useRef, useState } from "react";
import type { Keypair } from "@stellar/stellar-sdk";
import { formatXlm } from "./amount";
import { fund, submit } from "./chain";
import { StopArt, StopButton } from "./art";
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
    <section className="band field guard">
      <div>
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
            <p className="address key">{account.publicKey()}</p>
            <div className="actions">
              <CopyButton primary text={link}>
                Copy invite link
              </CopyButton>
            </div>
          </>
        ) : (
          <button className="primary big" disabled={busy} onClick={create}>
            {busy ? "Setting up…" : "Become a guardian"}
          </button>
        )}
        {error && (
          <p className="notice bad" role="alert">
            {error}
          </p>
        )}
      </div>
      <StopArt covered />
    </section>
  );
}

export function Guardian({ owner }: { owner: string }) {
  const [account] = useState<Keypair | null>(() => loadAccount("guardian"));
  const { vault, pending, offline, refresh } = useVault(owner);
  const task = useTask(refresh);
  const now = useNow();
  const alerts = useAlerts(pending.map((p) => String(p.id)));

  // An old "Stopped" message next to a new payment would look like it's about
  // the new one, so clear it when something arrives.
  const { dismiss } = task;
  const newest = pending.at(-1)?.id ?? 0n;
  const highest = useRef(0n);
  useEffect(() => {
    if (newest <= highest.current) return;
    highest.current = newest;
    dismiss();
  }, [newest, dismiss]);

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
      <NoticeBar notice={task.notice} dismiss={task.dismiss} />
      <section className={count > 0 ? "band field guard alert" : "band field guard"}>
        <div>
          <h1>
            {count === 0
              ? "All clear"
              : count === 1
                ? "This needs a second look"
                : `${count} things need a second look`}
          </h1>
          <p>
            {count === 0
              ? "Nothing is waiting. This page checks every few seconds while it's open."
              : isGuardian
                ? "Call them before you decide. Ask who it's for, and whether someone is rushing them."
                : "Tell their guardian, or call them yourself and ask who it's for."}
          </p>
          {alerts.canAsk && <button onClick={alerts.ask}>Turn on alerts</button>}
        </div>
        {count === 0 && <StopArt covered />}
      </section>
      {offline && (
        <p className="band" role="alert">
          Couldn't reach the Stellar network, so this may be out of date. Trying again…
        </p>
      )}
      {count > 0 && (
        <ul className="band field plain guard-list">
          {pending.map((item) => (
            <WaitingItem key={String(item.id)} item={item} now={now} wait={totalWait(item, wait)}>
              {(ready) =>
                item.action.tag === "SetGuardian" ? (
                  <p>
                    <b>You can't stop this one.</b> If they didn't mean to do it, they can stop it themselves.
                  </p>
                ) : !isGuardian ? (
                  <div className="locked">
                    <StopArt covered />
                    <p>Only their guardian can press this.</p>
                  </div>
                ) : (
                  <>
                    <StopButton
                      label={
                        task.busy === `stop${item.id}`
                          ? "Stopping…"
                          : item.action.tag === "Pay"
                            ? "Stop this payment"
                            : "Stop this change"
                      }
                      pressed={task.busy === `stop${item.id}`}
                      disabled={task.busy !== null}
                      onPress={() =>
                        task.run(
                          `stop${item.id}`,
                          () =>
                            submit(account, (c) => c.cancel({ caller: account.publicKey(), id: item.id })),
                          item.action.tag === "Pay"
                            ? "Stopped. The money is back in their vault."
                            : "Stopped. Nothing has changed.",
                        )
                      }
                    />
                    {ready && <p>The wait is over, so this could go through at any moment.</p>}
                  </>
                )
              }
            </WaitingItem>
          ))}
        </ul>
      )}
      {!isGuardian && (
        <section className="band watch-only">
          <h2>You can only watch from here</h2>
          <p>
            Stopping a payment only works in the browser where the guardian signed up. If that's you, open
            this page there.
          </p>
          <p>
            Trying the demo? Go back to the browser where you started it and choose “Open Sam's view”. To use
            two phones, become a guardian on this one, then open a new vault on the other with your invite
            link.
          </p>
          <a className="button" href="#/guard">
            Become a guardian
          </a>
        </section>
      )}
      <section className="band watching">
        <p>
          You're watching vault <Address value={owner} />, which holds {formatXlm(vault.balance)} XLM. New
          payments wait {formatWait(wait)}. If one looks fine, do nothing and it can go ahead after that.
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
