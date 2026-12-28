import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { formatXlm } from "./amount";
import {
  EXPLORER_URL,
  getSnapshot,
  type Action,
  type Pending,
  type Receipt,
  type Vault,
} from "./chain";
import { short } from "./store";

const POLL_MS = 5_000;
/** The ledger clock runs a few seconds behind ours. */
const LEDGER_LAG = 6;

export function formatWait(seconds: number): string {
  const units: [number, string][] = [
    [86_400, "day"],
    [3_600, "hour"],
    [60, "minute"],
    [1, "second"],
  ];
  const [size, unit] = units.find(([s]) => seconds >= s && seconds % s === 0) ?? [1, "second"];
  const count = seconds / size;
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

function formatCountdown(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${pad(m)}m`;
  return `${m}:${pad(seconds % 60)}`;
}

export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export type VaultState = {
  vault: Vault | null | undefined;
  pending: Pending[];
  offline: boolean;
  refresh: () => Promise<void>;
};

/** Keep a vault and its waiting list up to date. `vault` is undefined until
 * the first answer, and null if there isn't one. */
export function useVault(owner: string): VaultState {
  const [state, setState] = useState<Omit<VaultState, "refresh">>({
    vault: undefined,
    pending: [],
    offline: false,
  });
  // Answers can arrive out of order, so one that was asked for earlier must not
  // overwrite one that was asked for later.
  const asked = useRef(0);
  const shown = useRef(0);

  const refresh = useCallback(async () => {
    const ticket = ++asked.current;
    try {
      const { vault, pending } = await getSnapshot(owner);
      if (ticket < shown.current) return;
      shown.current = ticket;
      setState({ vault, pending, offline: false });
    } catch {
      if (ticket > shown.current) setState((s) => ({ ...s, offline: true }));
    }
  }, [owner]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(loop, POLL_MS);
    };
    void loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refresh]);

  return { ...state, refresh };
}

export type Notice = { text: string; hash?: string; bad?: boolean };

/** Run one transaction at a time and report how it went. */
export function useTask(after?: () => Promise<void>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  async function run<T>(
    key: string,
    work: () => Promise<Receipt<T>>,
    done: string | ((result: T) => string),
  ): Promise<boolean> {
    if (busy) return false;
    setBusy(key);
    setNotice(null);
    let outcome: Notice;
    try {
      const { result, hash } = await work();
      outcome = { text: typeof done === "string" ? done : done(result), hash };
    } catch (error) {
      outcome = { text: (error as Error).message, bad: true };
    }
    // Refresh first, so the message and the new balance appear together.
    await after?.();
    setNotice(outcome);
    setBusy(null);
    return !outcome.bad;
  }
  return { busy, notice, run, tell: setNotice, dismiss: () => setNotice(null) };
}

export function NoticeBar({ notice, dismiss }: { notice: Notice | null; dismiss: () => void }) {
  return (
    <div className="notice-slot" role="status">
      {notice && (
        <div className={notice.bad ? "notice bad" : "notice"}>
          <p>
            {notice.text}{" "}
            {notice.hash && (
              <a href={`${EXPLORER_URL}/tx/${notice.hash}`} target="_blank" rel="noreferrer">
                See it on Stellar
              </a>
            )}
          </p>
          <button className="quiet" onClick={dismiss}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}

export function Address({ value, names }: { value: string; names?: Record<string, string> }) {
  const name = names?.[value];
  return (
    <span title={value}>
      {name ? <b>{name}</b> : null} <span className="address">{short(value)}</span>
    </span>
  );
}

export function CopyButton({ text, children }: { text: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? "Copied" : children}
    </button>
  );
}

function describe(action: Action, names: Record<string, string>): { title: ReactNode; why: string } {
  switch (action.tag) {
    case "Pay":
      return {
        title: (
          <>
            Pay {formatXlm(action.values[1])} XLM to <Address value={action.values[0]} names={names} />
          </>
        ),
        why: "This address isn't a trusted contact.",
      };
    case "Trust":
      return {
        title: (
          <>
            Trust <Address value={action.values[0]} names={names} />
          </>
        ),
        why: "Once trusted, they can be paid with no wait at all.",
      };
    case "SetDelay":
      return {
        title: <>Shorten the wait to {formatWait(Number(action.values[0]))}</>,
        why: "This leaves less time to stop a bad payment.",
      };
    case "SetGuardian": {
      const next = action.values[0];
      return {
        title: next ? (
          <>
            Change the guardian to <Address value={next} names={names} />
          </>
        ) : (
          <>Remove the guardian</>
        ),
        why: "The current guardian loses the power to stop payments.",
      };
    }
  }
}

/** One thing that is waiting, with its countdown. */
export function WaitingItem({
  item,
  now,
  wait,
  names = {},
  children,
}: {
  item: Pending;
  now: number;
  /** How long this kind of item waits in total, to draw the bar. */
  wait: number;
  names?: Record<string, string>;
  children: (ready: boolean) => ReactNode;
}) {
  const left = Math.max(0, Number(item.unlock_at) + LEDGER_LAG - now);
  const { title, why } = describe(item.action, names);
  const percent = Math.min(100, (left / (wait + LEDGER_LAG)) * 100);
  return (
    <li className="waiting">
      <div className="waiting-head">
        <h3>{title}</h3>
        <span className="countdown">{left > 0 ? formatCountdown(left) : "Wait over"}</span>
      </div>
      <div className="bar" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>
      <p>{why}</p>
      <div className="actions">{children(left === 0)}</div>
    </li>
  );
}
