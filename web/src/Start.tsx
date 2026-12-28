import { useState, type FormEvent } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import { parseXlm } from "./amount";
import { fund, submit } from "./chain";
import { Lanes } from "./art";
import { createAccount, isAddress, loadAccount, saveDemo, saveName } from "./store";
import { formatWait } from "./ui";

export const WAITS = [60, 3_600, 86_400, 3 * 86_400, 7 * 86_400];

const DEMO_DEPOSIT = parseXlm("5000")!;

/** Build a ready-to-use vault with a guardian, one trusted contact and one stranger. */
async function createDemo(onStep: (step: string) => void) {
  onStep("Creating test accounts");
  const owner = createAccount("owner");
  const guardian = loadAccount("guardian") ?? createAccount("guardian");
  const friend = Keypair.random().publicKey();
  const stranger = Keypair.random().publicKey();
  await Promise.all([owner.publicKey(), guardian.publicKey(), friend, stranger].map(fund));
  saveName(friend, "Ada");
  saveName(stranger, "Bank security team");
  saveName(guardian.publicKey(), "Sam");

  onStep("Opening the vault");
  await submit(owner, (c) =>
    c.open({
      owner: owner.publicKey(),
      guardian: guardian.publicKey(),
      delay: 60n,
      contacts: [friend],
    }),
  );
  onStep("Adding 5,000 test XLM");
  await submit(owner, (c) =>
    c.deposit({ from: owner.publicKey(), owner: owner.publicKey(), amount: DEMO_DEPOSIT }),
  );
  saveDemo([]);
}

export function Start({ invitedBy, onOpened }: { invitedBy: string; onOpened: () => void }) {
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardian, setGuardian] = useState(invitedBy);
  const [delay, setDelay] = useState(WAITS[0]);

  async function attempt(work: () => Promise<void>) {
    setError(null);
    try {
      await work();
      onOpened();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStep(null);
    }
  }

  function open(event: FormEvent) {
    event.preventDefault();
    const address = guardian.trim();
    if (!isAddress(address)) {
      setError("That guardian address isn't right. It starts with G and has 56 characters.");
      return;
    }
    void attempt(async () => {
      setStep("Creating your test account");
      const owner = loadAccount("owner") ?? createAccount("owner");
      await fund(owner.publicKey());
      setStep("Opening your vault");
      await submit(owner, (c) =>
        c.open({
          owner: owner.publicKey(),
          guardian: address,
          delay: BigInt(delay),
          contacts: [],
        }),
      );
      saveName(address, "Guardian");
    });
  }

  const alert = error && (
    <p className="notice bad" role="alert">
      {error}
    </p>
  );

  return (
    <>
      <section className="band field hero">
        <div>
          <h1>Give your savings a second look</h1>
          <p className="lead">
            People you trust get paid straight away. Anyone new has to wait, and while they do, you or
            your guardian can stop the payment.
          </p>
          <div className="actions">
            <button className="primary big" disabled={step !== null} onClick={() => attempt(() => createDemo(setStep))}>
              {step ? `${step}…` : "Try a demo vault"}
            </button>
          </div>
          <p>Free test money, no wallet needed. Takes under a minute.</p>
          {!invitedBy && alert}
        </div>
        <Lanes />
      </section>
      <div className="band pair">
        <form className="card" onSubmit={open}>
          <h2>Open your own vault</h2>
          {invitedBy && <p>Your guardian sent you this link, so their address is already filled in.</p>}
          <label htmlFor="guardian">Your guardian's address</label>
          <input
            id="guardian"
            value={guardian}
            onChange={(e) => setGuardian(e.target.value)}
            placeholder="G…"
            autoComplete="off"
            spellCheck={false}
            required
          />
          <label htmlFor="delay">How long new payments wait</label>
          <select id="delay" value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
            {WAITS.map((s) => (
              <option key={s} value={s}>
                {formatWait(s)}
                {s === 60 ? " (for trying it out)" : ""}
              </option>
            ))}
          </select>
          {invitedBy && alert}
          <button className={invitedBy ? "primary" : undefined} disabled={step !== null}>
            Open vault
          </button>
        </form>
        <section className="card">
          <h2>Look out for someone else</h2>
          <p>
            Be the guardian for a parent, a partner or a friend. You'll see every payment that has to wait,
            and you can stop it.
          </p>
          <p>You can never take or move their money.</p>
          <a className="button" href="#/guard">
            Become a guardian
          </a>
        </section>
      </div>
    </>
  );
}
