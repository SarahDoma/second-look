// What this browser remembers. Keys are for testnet only: a real release would
// use a wallet or passkey instead of keeping secrets in local storage.
import { Keypair, StrKey } from "@stellar/stellar-sdk";

export type Role = "owner" | "guardian";

const PREFIX = "second-look:";
const get = (key: string) => localStorage.getItem(PREFIX + key);
const set = (key: string, value: string) => localStorage.setItem(PREFIX + key, value);

export function loadAccount(role: Role): Keypair | null {
  const secret = get(role);
  return secret ? Keypair.fromSecret(secret) : null;
}

export function createAccount(role: Role): Keypair {
  const pair = Keypair.random();
  set(role, pair.secret());
  return pair;
}

/** Names this person gave to addresses. Only ever stored in this browser. */
export function loadNames(): Record<string, string> {
  return JSON.parse(get("names") ?? "{}");
}

export function saveName(address: string, name: string) {
  set("names", JSON.stringify({ ...loadNames(), [address]: name }));
}

export type DemoStep = "trusted" | "stranger" | "stopped";

/** Steps finished in the demo, or `null` if this isn't a demo vault. */
export function loadDemo(): DemoStep[] | null {
  return JSON.parse(get("demo") ?? "null");
}

export function saveDemo(done: DemoStep[] | null) {
  set("demo", JSON.stringify(done));
}

export function clearVault() {
  for (const key of ["owner", "names", "demo"]) localStorage.removeItem(PREFIX + key);
}

export const isAddress = (text: string) => StrKey.isValidEd25519PublicKey(text);

export const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
