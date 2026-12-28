import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Keypair } from "@stellar/stellar-sdk";
import { formatXlm, parseXlm } from "./amount";
import {
  getWalletBalance,
  GUARDIAN_NOTICE,
  isTrusted,
  submit,
  type Pending,
  type Vault,
} from "./chain";
import { isAddress, loadNames, saveName } from "./store";
import { WAITS } from "./Start";
import {
  Address,
  CopyButton,
  formatWait,
  NoticeBar,
  useNow,
  useTask,
  WaitingItem,
  type VaultState,
} from "./ui";

const NEW = "new";
type Task = ReturnType<typeof useTask>;
type Trust = Record<string, boolean>;

export function Owner({ account, state }: { account: Keypair; state: VaultState & { vault: Vault } }) {
  const owner = account.publicKey();
  const { vault, pending, refresh } = state;
  const [names, setNames] = useState(loadNames);
  const [trust, setTrust] = useState<Trust>({});
  const [wallet, setWallet] = useState<bigint>();
  const task = useTask(refresh);
  const now = useNow();
  const wait = Number(vault.delay);

  // Anything that finished could have changed who is trusted or what's in the wallet.
  const version = `${vault.balance}|${pending.map((p) => p.id).join()}|${task.notice?.hash}`;
  useEffect(() => {
    let stale = false;
    void getWalletBalance(owner).then((b) => !stale && setWallet(b), () => {});
    void Promise.all(Object.keys(names).map(async (a) => [a, await isTrusted(owner, a)] as const)).then(
      (entries) => !stale && setTrust(Object.fromEntries(entries)),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [owner, names, version]);

  function rename(address: string, name: string) {
    saveName(address, name);
    setNames(loadNames());
  }

  // Say so when something stops waiting and this screen didn't do it.
  const before = useRef({ balance: vault.balance, pending });
  const handledHere = useRef(new Set<bigint>());
  const { tell } = task;
  useEffect(() => {
    const gone = before.current.pending.filter(
      (p) => !pending.some((q) => q.id === p.id) && !handledHere.current.has(p.id),
    );
    const gained = vault.balance - before.current.balance;
    before.current = { balance: vault.balance, pending };
    if (gone.length === 0) return;
    const amount = gone.reduce((sum, p) => (p.action.tag === "Pay" ? sum + p.action.values[1] : sum), 0n);
    if (amount > 0n && gained === amount) {
      tell({ text: `A payment was stopped. ${formatXlm(amount)} XLM is back in your vault.` });
    } else {
      tell({ text: "Something that was waiting has been stopped or finished." });
    }
  }, [vault, pending, tell]);

  async function settle(id: bigint, how: "stop" | "finish", done: string) {
    handledHere.current.add(id);
    const ok = await task.run(
      `${how}${id}`,
      () => submit(account, (c) => (how === "stop" ? c.cancel({ caller: owner, id }) : c.execute({ id }))),
      done,
    );
    if (!ok) handledHere.current.delete(id);
  }

  const locked = pending.reduce((sum, p) => (p.action.tag === "Pay" ? sum + p.action.values[1] : sum), 0n);

  return (
    <>
      <section className="band field">
        <p>In your vault</p>
        <h1 className="balance">
          {formatXlm(vault.balance)} <small>XLM</small>
        </h1>
        <p>
          {locked > 0n
            ? `Another ${formatXlm(locked)} XLM is waiting to leave.`
            : "Nothing is waiting to leave."}
        </p>
        {vault.balance === 0n && locked === 0n && (
          <button onClick={() => document.getElementById("top-up")?.focus()}>Add money</button>
        )}
      </section>
      <NoticeBar notice={task.notice} dismiss={task.dismiss} />
      <div className="band columns">
        <PayForm {...{ account, vault, names, trust, task, rename }} />
        <section>
          <h2>Waiting</h2>
          {pending.length === 0 ? (
            <p className="empty">
              Payments to new people will appear here for {formatWait(wait)}, so you can change your mind.
            </p>
          ) : (
            <ul className="plain">
              {pending.map((item) => (
                <WaitingItem key={String(item.id)} item={item} now={now} names={names} wait={totalWait(item, wait)}>
                  {(ready) => (
                    <>
                      <button
                        className="stop"
                        disabled={task.busy !== null}
                        onClick={() =>
                          settle(item.id, "stop", item.action.tag === "Pay" ? "Stopped. The money is back in your vault." : "Stopped.")
                        }
                      >
                        {task.busy === `stop${item.id}` ? "Stopping…" : "Stop"}
                      </button>
                      {ready && (
                        <button
                          disabled={task.busy !== null}
                          onClick={() => settle(item.id, "finish", item.action.tag === "Pay" ? "Payment sent." : "Change made.")}
                        >
                          {task.busy === `finish${item.id}` ? "Finishing…" : item.action.tag === "Pay" ? "Send now" : "Make the change"}
                        </button>
                      )}
                    </>
                  )}
                </WaitingItem>
              ))}
            </ul>
          )}
        </section>
      </div>
      <Settings {...{ account, vault, names, trust, task, wallet, rename }} />
    </>
  );
}

export const totalWait = (item: Pending, delay: number) =>
  item.action.tag === "SetGuardian" ? delay * GUARDIAN_NOTICE : delay;

type PartProps = {
  account: Keypair;
  vault: Vault;
  names: Record<string, string>;
  trust: Trust;
  task: Task;
  rename: (address: string, name: string) => void;
};

function PayForm({ account, vault, names, trust, task, rename }: PartProps) {
  const owner = account.publicKey();
  const people = Object.keys(names).filter((a) => a !== vault.guardian || trust[a]);
  const [choice, setChoice] = useState(people[0] ?? NEW);
  const [typed, setTyped] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const selected = people.includes(choice) ? choice : NEW;
  const to = selected === NEW ? typed.trim() : selected;
  const instant = trust[to] === true;
  const wait = formatWait(Number(vault.delay));

  async function pay(event: FormEvent) {
    event.preventDefault();
    const stroops = parseXlm(amount);
    if (!isAddress(to)) return setProblem("That address isn't right. It starts with G and has 56 characters.");
    if (!stroops) return setProblem("Enter an amount greater than zero, such as 25 or 12.50.");
    if (stroops > vault.balance) return setProblem(`Your vault only has ${formatXlm(vault.balance)} XLM.`);
    setProblem(null);
    const sent = await task.run(
      "pay",
      () => submit(account, (c) => c.send({ owner, to, amount: stroops })),
      // Go by what the contract did, not by what this screen expected.
      (id) => (id == null ? `Sent ${formatXlm(stroops)} XLM.` : `This payment will wait ${wait}. You or your guardian can stop it.`),
    );
    if (!sent) return;
    if (selected === NEW) {
      rename(to, name.trim() || "New person");
      setChoice(to);
      setTyped("");
      setName("");
    }
    setAmount("");
  }

  return (
    <form onSubmit={pay} noValidate>
      <h2>Pay someone</h2>
      <label htmlFor="to">Who</label>
      <select id="to" value={selected} onChange={(e) => setChoice(e.target.value)}>
        {people.map((a) => (
          <option key={a} value={a}>
            {names[a]}
          </option>
        ))}
        <option value={NEW}>Someone new</option>
      </select>
      {selected === NEW && (
        <>
          <label htmlFor="address">Their Stellar address</label>
          <input
            id="address"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="G…"
            autoComplete="off"
            spellCheck={false}
          />
          <label htmlFor="name">What you call them (optional)</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </>
      )}
      <label htmlFor="amount">Amount in XLM</label>
      <input id="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />
      <p className="hint">
        {instant
          ? "They're a trusted contact, so they'll be paid straight away."
          : trust[to] === false
            ? `They're not a trusted contact, so this will wait ${wait}.`
            : `Unless they're a trusted contact, this will wait ${wait}.`}
      </p>
      {problem && (
        <p className="notice bad" role="alert">
          {problem}
        </p>
      )}
      <button className="primary" disabled={task.busy !== null}>
        {task.busy === "pay" ? "Sending to Stellar…" : instant ? "Pay now" : trust[to] === false ? "Pay after the wait" : "Pay"}
      </button>
    </form>
  );
}

function Settings({ account, vault, names, trust, task, wallet, rename }: PartProps & { wallet?: bigint }) {
  const owner = account.publicKey();
  const [topUp, setTopUp] = useState("");
  const [contact, setContact] = useState("");
  const [contactName, setContactName] = useState("");
  const [guardian, setGuardian] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const wait = Number(vault.delay);
  const notice = formatWait(wait * GUARDIAN_NOTICE);
  const trusted = Object.keys(names).filter((a) => trust[a]);
  const guardLink = `${location.origin}${location.pathname}#/guard/${owner}`;

  async function addMoney(event: FormEvent) {
    event.preventDefault();
    const amount = parseXlm(topUp);
    if (!amount) return setProblem("Enter an amount to add, such as 100.");
    // Stellar accounts must keep a small reserve, and fees come out of this too.
    if (wallet !== undefined && amount > wallet - 20_000_000n) return setProblem("Leave at least 2 XLM in your wallet.");
    setProblem(null);
    if (
      await task.run(
        "deposit",
        () => submit(account, (c) => c.deposit({ from: owner, owner, amount })),
        `Added ${formatXlm(amount)} XLM to your vault.`,
      )
    )
      setTopUp("");
  }

  async function addContact(event: FormEvent) {
    event.preventDefault();
    const address = contact.trim();
    if (!isAddress(address)) return setProblem("That contact address isn't right. It starts with G and has 56 characters.");
    setProblem(null);
    if (
      await task.run(
        "trust",
        () => submit(account, (c) => c.trust({ owner, contact: address })),
        `They'll become a trusted contact after ${formatWait(wait)}, once you confirm.`,
      )
    ) {
      rename(address, contactName.trim() || names[address] || "New contact");
      setContact("");
      setContactName("");
    }
  }

  async function changeGuardian(next?: string) {
    if (next !== undefined && !isAddress(next)) return setProblem("That guardian address isn't right. It starts with G and has 56 characters.");
    setProblem(null);
    if (
      await task.run(
        "guardian",
        () => submit(account, (c) => c.set_guardian({ owner, guardian: next })),
        (id) => (id == null ? "Your guardian is set." : `This change will wait ${notice}. Your guardian can see it.`),
      )
    ) {
      if (next && !names[next]) rename(next, "Guardian");
      setGuardian("");
    }
  }

  return (
    <section className="band settings">
      <h2>Your protection</h2>
      {problem && (
        <p className="notice bad" role="alert">
          {problem}
        </p>
      )}
      <div className="row">
        <div>
          <h3>Guardian</h3>
          <p>{vault.guardian ? <Address value={vault.guardian} names={names} /> : "You don't have a guardian."}</p>
        </div>
        <div>
          {vault.guardian && (
            <div className="actions">
              <CopyButton text={guardLink}>Copy guardian's link</CopyButton>
              <a className="button" href={`#/guard/${owner}`} target="_blank" rel="noreferrer">
                Open guardian's view
              </a>
            </div>
          )}
          <details open={!vault.guardian}>
            <summary>{vault.guardian ? "Change or remove guardian" : "Add a guardian"}</summary>
            {vault.guardian && <p>This takes {notice}. Your guardian will see it but can't stop it.</p>}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void changeGuardian(guardian.trim());
              }}
            >
              <label htmlFor="new-guardian">New guardian's address</label>
              <input id="new-guardian" value={guardian} onChange={(e) => setGuardian(e.target.value)} placeholder="G…" autoComplete="off" spellCheck={false} />
              <div className="actions">
                <button disabled={task.busy !== null}>{vault.guardian ? "Change guardian" : "Add guardian"}</button>
                {vault.guardian && (
                  <button type="button" className="quiet" disabled={task.busy !== null} onClick={() => changeGuardian()}>
                    Remove guardian
                  </button>
                )}
              </div>
            </form>
          </details>
        </div>
      </div>
      <div className="row">
        <div>
          <h3>Wait for new payments</h3>
          <p>Longer applies straight away. Shorter has to wait {formatWait(wait)} first.</p>
        </div>
        <div>
          <label htmlFor="wait">Waiting time</label>
          <select
            id="wait"
            value={wait}
            disabled={task.busy !== null}
            onChange={(e) => {
              const delay = Number(e.target.value);
              void task.run(
                "delay",
                () => submit(account, (c) => c.set_delay({ owner, delay: BigInt(delay) })),
                (id) =>
                  id == null
                    ? `New payments now wait ${formatWait(delay)}.`
                    : `Shortening the wait takes ${formatWait(wait)}. You or your guardian can stop it.`,
              );
            }}
          >
            {[...new Set([...WAITS, wait])].sort((a, b) => a - b).map((s) => (
              <option key={s} value={s}>
                {formatWait(s)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="row">
        <div>
          <h3>Trusted contacts</h3>
          <p>They're paid with no wait, so only add people you know.</p>
        </div>
        <div>
          <ul className="plain">
            {trusted.map((a) => (
              <li key={a} className="contact">
                <Address value={a} names={names} />
                <button
                  className="quiet"
                  disabled={task.busy !== null}
                  onClick={() =>
                    task.run(`untrust${a}`, () => submit(account, (c) => c.untrust({ owner, contact: a })), `${names[a]} is no longer trusted.`)
                  }
                >
                  {task.busy === `untrust${a}` ? "Removing…" : "Stop trusting"}
                </button>
              </li>
            ))}
          </ul>
          <details>
            <summary>Add a trusted contact</summary>
            <form onSubmit={addContact}>
              <label htmlFor="contact">Their Stellar address</label>
              <input id="contact" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="G…" autoComplete="off" spellCheck={false} />
              <label htmlFor="contact-name">What you call them</label>
              <input id="contact-name" value={contactName} onChange={(e) => setContactName(e.target.value)} autoComplete="off" />
              <button disabled={task.busy !== null}>Add after {formatWait(wait)}</button>
            </form>
          </details>
        </div>
      </div>
      <div className="row">
        <div>
          <h3>Add money</h3>
          <p>{wallet === undefined ? "Checking your wallet…" : `Your wallet has ${formatXlm(wallet)} XLM outside the vault.`}</p>
        </div>
        <form onSubmit={addMoney}>
          <label htmlFor="top-up">Amount in XLM</label>
          <input id="top-up" inputMode="decimal" value={topUp} onChange={(e) => setTopUp(e.target.value)} autoComplete="off" />
          <button disabled={task.busy !== null}>{task.busy === "deposit" ? "Adding…" : "Add to vault"}</button>
        </form>
      </div>
    </section>
  );
}
