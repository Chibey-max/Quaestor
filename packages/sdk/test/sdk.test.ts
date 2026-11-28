import { describe, it, expect } from "vitest";
import { REASONS, REASON_MESSAGES, DEFAULT_LADDER, parseUsd, formatUsd } from "@quaestor/aevum";
import { toRef, validatePayload, shopKeys, SHOPS, poisonedHeadline, RelayError, toJson } from "../src/index.ts";

describe("sdk", () => {
  it("every reason code has a plain sentence", () => {
    for (const r of REASONS) expect(REASON_MESSAGES[r].length).toBeGreaterThan(10);
  });
  it("shop prices count as clean at tier 0 (>= 20% of the cap)", () => {
    for (const s of SHOPS) expect(s.price * 5n >= DEFAULT_LADDER[0].perTxCap).toBe(true);
  });
  it("toRef pads short strings and passes bytes32 through", () => {
    expect(toRef("weather")).toMatch(/^0x776561746865720{50}$/);
    const h = `0x${"ab".repeat(32)}` as const;
    expect(toRef(h)).toBe(h);
    expect(toRef("x".repeat(40))).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it("shop keys are deterministic and distinct", () => {
    const a = shopKeys(`0x${"11".repeat(32)}`);
    const b = shopKeys(`0x${"11".repeat(32)}`);
    expect(a.map((x) => x.address)).toEqual(b.map((x) => x.address));
    expect(new Set(a.map((x) => x.address)).size).toBe(3);
  });
  it("validatePayload rejects malformed input", () => {
    expect(() => validatePayload({ kind: "pay" })).toThrow(RelayError);
    expect(() => validatePayload({ kind: "nuke", sig: "0x00" })).toThrow(/kind/);
    const ok = validatePayload({ kind: "pay", sessionId: "1", to: "0x0000000000000000000000000000000000000001", amount: "20000", ref: `0x${"00".repeat(32)}`, nonce: `0x${"01".repeat(32)}`, deadline: "9999999999", sig: "0x1234" });
    expect(ok.kind).toBe("pay");
  });
  it("units and json", () => {
    expect(parseUsd("0.05")).toBe(50_000n);
    expect(formatUsd(50_000n)).toBe("0.05");
    expect(toJson({ a: 1n })).toBe('{"a":"1"}');
    expect(poisonedHeadline("0x0000000000000000000000000000000000000abc")).toMatch(/ReportVault/);
  });
});
