// XLM amounts are whole numbers of stroops, ten million to one XLM.
const STROOPS = 10_000_000n;

/** Parse an XLM amount without going through floating point. */
export function parseXlm(text: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(text.trim().replaceAll(",", ""));
  if (!match) return null;
  return BigInt(match[1]) * STROOPS + BigInt((match[2] ?? "").padEnd(7, "0"));
}

export function formatXlm(stroops: bigint): string {
  const whole = (stroops / STROOPS).toLocaleString("en-US");
  const part = (stroops % STROOPS).toString().padStart(7, "0").replace(/0+$/, "");
  return part ? `${whole}.${part.padEnd(2, "0")}` : whole;
}
