import { useState, type FormEvent } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import { parseXlm } from "./amount";
import { fund, submit } from "./chain";
import { createAccount, isAddress, loadAccount, saveName } from "./store";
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
  saveName(friend, "Ada (trusted)");
  saveName(stranger, "“Bank security team”");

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

  return (
    <>
      <section className="band field">
        <h1>A savings vault that gives you time to spot a scam</h1>
        <p className="lead">
          People you trust are paid straight away. Anyone new has to wait, and while they wait, you or
          someone you chose can stop the payment.
        </p>
        <div className="actions">
          <button className="primary" disabled={step !== null} onClick={() => attempt(() => createDemo(setStep))}>
            {step ? `${step}…` : "Try a demo vault"}
          </button>
          <a className="button" href="#/guard">
            I'm someone's guardian
          </a>
        </div>
        <p>The demo uses free test money and takes under a minute to set up.</p>
        {error && (
          <p className="notice bad" role="alert">
            {error}
          </p>
        )}
      </section>
      <section className="band">
        <form className="narrow" onSubmit={open}>
          <h2>Open your own vault</h2>
          {invitedBy && <p>Your guardian sent you this link, so their address is already filled in.</p>}
          <label htmlFor="guardian">Guardian's address</label>
          <input
            id="guardian"
            value={guardian}
            onChange={(e) => setGuardian(e.target.value)}
            placeholder="G…"
            autoComplete="off"
            spellCheck={false}
            required
          />
          <p className="hint">They get this by opening Second Look and choosing “I'm someone's guardian”.</p>
          <label htmlFor="delay">How long new payments wait</label>
          <select id="delay" value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
            {WAITS.map((s) => (
              <option key={s} value={s}>
                {formatWait(s)}
                {s === 60 ? " (for trying it out)" : ""}
              </option>
            ))}
          </select>
          <button disabled={step !== null}>Open vault</button>
        </form>
      </section>
    </>
  );
}
