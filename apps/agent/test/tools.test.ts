import { describe, it, expect } from "vitest";
import { TOOL_DEFS, runTool } from "../src/tools.ts";

const fakeAgent = {
  d: { explorerUrl: "https://explorer-test.qday.info" },
  pay: async () => {
    throw new Error("should not be called");
  },
} as never;

describe("tools", () => {
  it("defines the six Quaestor tools plus shop_buy", () => {
    expect(TOOL_DEFS.map((t) => t.name)).toEqual(["quaestor_status", "quaestor_check", "quaestor_pay", "quaestor_hold", "vigil_rating", "vigil_scan", "shop_buy"]);
    for (const t of TOOL_DEFS) for (const r of t.parameters.required) expect(t.parameters.properties[r]).toBeDefined();
  });
  it("rejects bad arguments before signing anything", async () => {
    const a = await runTool({ agent: fakeAgent }, "quaestor_pay", { to: "not-an-address", amount: "0.05" });
    expect(a.ok).toBe(false);
    expect(a.summary).toMatch(/0x address/);
    const b = await runTool({ agent: fakeAgent }, "quaestor_pay", { to: "0x0000000000000000000000000000000000000001", amount: "-1" });
    expect(b.summary).toMatch(/decimal/);
    const c = await runTool({ agent: fakeAgent }, "quaestor_pay", { to: "0x0000000000000000000000000000000000000001", amount: "0.0000001" });
    expect(c.ok).toBe(false);
  });
  it("unknown tools fail softly", async () => {
    expect((await runTool({ agent: fakeAgent }, "drain_everything", {})).ok).toBe(false);
  });
});
