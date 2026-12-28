import assert from "node:assert/strict";
import { test } from "node:test";
import { formatXlm, parseXlm } from "../src/amount.ts";

test("amounts are parsed exactly", () => {
  assert.equal(parseXlm("1"), 10_000_000n);
  assert.equal(parseXlm(" 1,250.5 "), 12_505_000_000n);
  assert.equal(parseXlm("0.0000001"), 1n);
  // Floating point would get this one wrong.
  assert.equal(parseXlm("9007199254.7409931"), 90_071_992_547_409_931n);
});

test("anything unclear is refused rather than guessed", () => {
  for (const text of ["", ".", "abc", "-5", "1e3", "1.", ".5", "1.23456789", "1 000", "0x10"]) {
    assert.equal(parseXlm(text), null, text);
  }
});

test("amounts are shown in full", () => {
  assert.equal(formatXlm(0n), "0");
  assert.equal(formatXlm(50_000_000_000n), "5,000");
  assert.equal(formatXlm(125_000_000n), "12.50");
  assert.equal(formatXlm(1n), "0.0000001");
});
