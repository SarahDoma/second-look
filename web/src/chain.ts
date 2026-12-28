// Everything that talks to Stellar.
import { contract, Keypair, Networks } from "@stellar/stellar-sdk";
import { parseXlm } from "./amount";

export const CONTRACT_ID: string =
  import.meta.env.VITE_CONTRACT_ID ??
  "CBBBAQGTJYL5VTCUUMCDCXPZKRPMLC3URL77GBEUUWWUCHJZQP2TXMVO";
const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";
export const EXPLORER_URL = "https://stellar.expert/explorer/testnet";

/** Matches `GUARDIAN_NOTICE` in the contract. */
export const GUARDIAN_NOTICE = 3;

export type Vault = { balance: bigint; delay: bigint; guardian?: string | null };

export type Action =
  | { tag: "Pay"; values: readonly [string, bigint] }
  | { tag: "Trust"; values: readonly [string] }
  | { tag: "SetDelay"; values: readonly [bigint] }
  | { tag: "SetGuardian"; values: readonly [string | null | undefined] };

export type Pending = {
  id: bigint;
  owner: string;
  action: Action;
  unlock_at: bigint;
};

type Tx<T> = Promise<contract.AssembledTransaction<T>>;
type MaybeId = bigint | null | undefined;

interface SecondLook {
  open(a: { owner: string; guardian?: string; delay: bigint; contacts: string[] }): Tx<null>;
  deposit(a: { from: string; owner: string; amount: bigint }): Tx<null>;
  send(a: { owner: string; to: string; amount: bigint }): Tx<MaybeId>;
  trust(a: { owner: string; contact: string }): Tx<bigint>;
  untrust(a: { owner: string; contact: string }): Tx<null>;
  set_delay(a: { owner: string; delay: bigint }): Tx<MaybeId>;
  set_guardian(a: { owner: string; guardian?: string }): Tx<MaybeId>;
  cancel(a: { caller: string; id: bigint }): Tx<null>;
  execute(a: { id: bigint }): Tx<null>;
  vault(a: { owner: string }): Tx<Vault>;
  is_trusted(a: { owner: string; contact: string }): Tx<boolean>;
  pending(a: { id: bigint }): Tx<Omit<Pending, "id">>;
  pending_ids(a: { owner: string }): Tx<bigint[]>;
}

const base = {
  contractId: CONTRACT_ID,
  networkPassphrase: Networks.TESTNET,
  rpcUrl: RPC_URL,
};

/** The contract's interface is read from the chain once and then reused. */
let readerPromise: Promise<contract.Client & SecondLook> | undefined;
function reader() {
  readerPromise ??= contract.Client.from<SecondLook>(base).catch((error) => {
    readerPromise = undefined;
    throw error;
  });
  return readerPromise;
}

const ERRORS: Record<number, string> = {
  1: "This account already has a vault.",
  2: "There is no vault for this account yet.",
  3: "Enter an amount greater than zero.",
  4: "There isn't enough money in the vault for that.",
  5: "Choose a wait between 1 minute and 7 days.",
  6: "You can't be your own guardian. Use someone else's address.",
  7: "That address can't be a trusted contact.",
  8: "That address can't receive payments.",
  9: "That person is already a trusted contact.",
  10: "That person isn't a trusted contact.",
  11: "That was already finished or stopped.",
  12: "Too many things are waiting. Stop or finish one first.",
  13: "That's too many contacts to start with. The limit is 10.",
  14: "The wait isn't over yet. Try again in a few seconds.",
  15: "Only the owner or their guardian can stop this.",
  16: "That's already the current setting.",
};

export class ContractError extends Error {
  constructor(readonly code: number) {
    super(ERRORS[code] ?? `The vault refused this (code ${code}).`);
  }
}

function explain(error: unknown): Error {
  const text = error instanceof Error ? error.message : String(error);
  const code = /Error\(Contract, #(\d+)\)/.exec(text)?.[1];
  if (code) return new ContractError(Number(code));
  console.error(error);
  if (error instanceof TypeError || /network|fetch|timeout/i.test(text)) {
    return new Error("Couldn't reach the Stellar network. Check your connection and try again.");
  }
  return new Error("The Stellar network didn't accept that. Try again in a moment.");
}

async function read<T>(call: (c: SecondLook) => Tx<T>): Promise<T> {
  try {
    return (await call(await reader())).result;
  } catch (error) {
    throw explain(error);
  }
}

export type Receipt<T> = { result: T; hash?: string };

/** Sign with `signer`, submit, and wait for the network to confirm. */
export async function submit<T>(
  signer: Keypair,
  call: (c: SecondLook) => Tx<T>,
): Promise<Receipt<T>> {
  try {
    const { spec } = await reader();
    const client = new contract.Client(spec, {
      ...base,
      publicKey: signer.publicKey(),
      ...contract.basicNodeSigner(signer, Networks.TESTNET),
    }) as contract.Client & SecondLook;
    const sent = await (await call(client)).signAndSend();
    return { result: sent.result, hash: sent.sendTransactionResponse?.hash };
  } catch (error) {
    throw explain(error);
  }
}

/** The vault, or `null` if this account hasn't opened one. */
async function getVault(owner: string): Promise<Vault | null> {
  try {
    return await read((c) => c.vault({ owner }));
  } catch (error) {
    if (error instanceof ContractError && error.code === 2) return null;
    throw error;
  }
}

async function getPending(owner: string): Promise<Pending[]> {
  const ids = await read((c) => c.pending_ids({ owner }));
  const items = await Promise.all(
    ids.map(async (id) => {
      try {
        return { id, ...(await read((c) => c.pending({ id }))) };
      } catch (error) {
        // Finished or stopped between the two reads.
        if (error instanceof ContractError && error.code === 11) return null;
        throw error;
      }
    }),
  );
  return items.filter((item) => item !== null);
}

/**
 * The vault and its waiting list, as they were at the same moment. They take
 * separate reads, so if the vault changed in between, read them again.
 */
export async function getSnapshot(owner: string): Promise<{ vault: Vault | null; pending: Pending[] }> {
  let vault = await getVault(owner);
  for (let attempt = 0; ; attempt++) {
    const pending = vault ? await getPending(owner) : [];
    const after = await getVault(owner);
    if (after?.balance === vault?.balance || attempt === 2) return { vault: after, pending };
    vault = after;
  }
}

export const isTrusted = (owner: string, contact: string) =>
  read((c) => c.is_trusted({ owner, contact }));

/** XLM held in the account itself, outside the vault. */
export async function getWalletBalance(address: string): Promise<bigint> {
  const response = await fetch(`${HORIZON_URL}/accounts/${address}`);
  if (!response.ok) return 0n;
  const account: { balances: { asset_type: string; balance: string }[] } = await response.json();
  const native = account.balances.find((b) => b.asset_type === "native");
  return native ? (parseXlm(native.balance) ?? 0n) : 0n;
}

/** Ask the testnet faucet to create and fund an account. */
export async function fund(address: string): Promise<void> {
  const response = await fetch(`${FRIENDBOT_URL}/?addr=${address}`);
  if (response.ok) return;
  // The faucet also refuses accounts it has already funded, which is fine.
  const existing = await fetch(`${HORIZON_URL}/accounts/${address}`);
  if (!existing.ok) throw new Error("The testnet faucet is busy. Try again in a minute.");
}
