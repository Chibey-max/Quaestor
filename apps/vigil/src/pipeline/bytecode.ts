import type { Finding } from "./types.ts";

const EIP1967_SLOT = "360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const EIP1167_PREFIX = "363d3d373d3d3d363d73"; // minimal proxy clone

export interface BytecodeScan {
  selfdestruct: boolean;
  delegatecall: boolean;
  callcode: boolean;
  eip1967: boolean;
  minimalProxy: boolean;
  size: number;
}

function stripMetadata(hex: string): string {
  if (hex.length < 4) return hex;
  const len = parseInt(hex.slice(-4), 16);
  const cut = (len + 2) * 2;
  return cut < hex.length && len > 0 && len < 200 ? hex.slice(0, hex.length - cut) : hex;
}

/**
 * Walk the runtime code instruction by instruction, skipping PUSH data and bytes after a terminator until the
 * next JUMPDEST (constant data lives there and would be misread as opcodes).
 */
export function scanBytecode(code: `0x${string}`): BytecodeScan {
  const raw = code.replace(/^0x/, "").toLowerCase();
  const hex = stripMetadata(raw);
  const b = Buffer.from(hex, "hex");
  const r: BytecodeScan = {
    selfdestruct: false,
    delegatecall: false,
    callcode: false,
    eip1967: raw.includes(EIP1967_SLOT),
    minimalProxy: raw.startsWith(EIP1167_PREFIX),
    size: b.length,
  };
  let reachable = true;
  for (let i = 0; i < b.length; i++) {
    const op = b[i]!;
    if (!reachable) {
      if (op === 0x5b) reachable = true;
      else continue;
    }
    if (op >= 0x60 && op <= 0x7f) {
      i += op - 0x5f;
      continue;
    }
    if (op === 0xff) r.selfdestruct = true;
    if (op === 0xf4) r.delegatecall = true;
    if (op === 0xf2) r.callcode = true;
    if (op === 0x00 || op === 0x56 || op === 0xf3 || op === 0xfd || op === 0xfe) reachable = false;
  }
  return r;
}

export function bytecodeFindings(s: BytecodeScan, hasSource: boolean): Finding[] {
  const f: Finding[] = [];
  // With verified source the rules see the real code; opcode bytes found by a linear walk may be constant data.
  if (s.selfdestruct && !hasSource) f.push({ id: "B1-selfdestruct", title: "SELFDESTRUCT opcode present", severity: "High", source: "bytecode", explanation: "The deployed code contains SELFDESTRUCT.", fix: "Check who can reach it." });
  if (s.callcode && !hasSource) f.push({ id: "B2-callcode", title: "CALLCODE opcode present", severity: "High", source: "bytecode", explanation: "CALLCODE runs foreign code in this contract's context (deprecated, dangerous).", fix: "Avoid CALLCODE." });
  if (s.delegatecall && !s.eip1967 && !s.minimalProxy && !hasSource) f.push({ id: "B3-delegatecall", title: "DELEGATECALL opcode present", severity: "Medium", source: "bytecode", explanation: "The deployed code can run foreign code in its own storage context.", fix: "Get the verified source and check the target." });
  if (s.eip1967 || s.minimalProxy) f.push({ id: "B4-proxy", title: s.minimalProxy ? "Minimal proxy (EIP-1167 clone)" : "EIP-1967 proxy slot present", severity: "Medium", source: "bytecode", explanation: "This is a proxy; the logic lives at another address and may change.", fix: "Scan the implementation too." });
  return f;
}
