import { useState, type FormEvent } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import { parseXlm } from "./amount";
import { fund, submit } from "./chain";
import { Phones, StopButton } from "./art";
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

  const form = (
    <form className="card" onSubmit={open}>
      <h2>Open your own vault</h2>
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
      <button className={invitedBy ? "primary big" : undefined} disabled={step !== null}>
        {invitedBy && step ? `${step}…` : "Open vault"}
      </button>
    </form>
  );

  // Someone following an invite has one thing to do. Offering the demo here
  // would open a vault with the wrong guardian.
  if (invitedBy) {
    return (
      <section className="band field invited">
        <div>
          <h1>Someone wants to look out for you</h1>
          <p className="lead">
            Open your vault here and they'll be its guardian. They can stop a payment that looks like a scam,
            but they can never take your money.
          </p>
          <p>It uses free test money, and no wallet is needed.</p>
        </div>
        {form}
      </section>
    );
  }

  return (
    <>
      <section className="band field hero">
        <h1>Savings with a stop button</h1>
        <p className="lead">
          New payments wait. If one looks like a scam, you or someone you trust can stop it before the money
          leaves.
        </p>
        <button
          className="primary big"
          disabled={step !== null}
          onClick={() => attempt(() => createDemo(setStep))}
        >
          {step ? `${step}…` : "Try a demo vault"}
        </button>
        <p>Free test money, no wallet needed. Takes under a minute.</p>
        {alert}
        <PressMe />
      </section>
      <section className="band">
        <h2>One payment, two people looking</h2>
        <Phones />
      </section>
      <div className="band pair tinted">
        {form}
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

/** A button to play with. Nothing here touches the network. */
function PressMe() {
  const [stopped, setStopped] = useState(false);
  return (
    <div className="press-me">
      <div className="slip">
        <small>Waiting to leave</small>
        <strong>{stopped ? "Nothing" : "3,000 XLM"}</strong>
        <small>{stopped ? "You're all clear" : "to “Bank security team”"}</small>
      </div>
      <StopButton
        label={stopped ? "Stopped. Press to start again" : "Go on, press it"}
        pressed={stopped}
        onPress={() => setStopped(!stopped)}
      />
      <div className="slip" aria-live="polite">
        <small>In your vault</small>
        <strong>{stopped ? "4,900 XLM" : "1,900 XLM"}</strong>
        <small>{stopped ? "The 3,000 is back" : "3,000 less than before"}</small>
      </div>
    </div>
  );
}
