#!/usr/bin/env node
// Fails the build if any deployed bytecode uses an opcode Aevum's Shanghai EVM does not have
// (Cancun: TLOAD 0x5c, TSTORE 0x5d, MCOPY 0x5e, BLOBHASH 0x49, BLOBBASEFEE 0x4a).
// Walks the code properly, skipping PUSH data and the CBOR metadata tail.
// Inspired by the Aevum Starter Kit's check-shanghai.mjs (MIT); rewritten for this repo.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const BANNED = { 0x5c: "TLOAD", 0x5d: "TSTORE", 0x5e: "MCOPY", 0x49: "BLOBHASH", 0x4a: "BLOBBASEFEE" };
const outDir = process.argv[2] ?? "contracts/out";
const SKIP = /(\.t\.sol|\.s\.sol|forge-std|Std|Vm|console|Test|Script)/;

function* files(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) {
      if (!SKIP.test(f)) yield* files(p);
    } else if (f.endsWith(".json")) yield p;
  }
}

function stripMetadata(hex) {
  if (hex.length < 4) return hex;
  const len = parseInt(hex.slice(-4), 16);
  const cut = (len + 2) * 2;
  return cut < hex.length ? hex.slice(0, hex.length - cut) : hex;
}

// The source map has exactly one entry per instruction of the code section, so walking that many
// instructions covers all code and none of the trailing data (via-IR stores constants such as event topics
// after the code, and those bytes would otherwise be misread as opcodes).
function scan(hex, sourceMap) {
  const code = Buffer.from(stripMetadata(hex.replace(/^0x/, "")), "hex");
  const limit = sourceMap ? sourceMap.split(";").length : Infinity;
  const hits = [];
  let n = 0;
  for (let i = 0; i < code.length && n < limit; i++, n++) {
    const op = code[i];
    if (BANNED[op]) hits.push(`${BANNED[op]}@${i}`);
    if (op >= 0x60 && op <= 0x7f) i += op - 0x5f;
  }
  return hits;
}

let bad = 0, checked = 0;
for (const f of files(outDir)) {
  const j = JSON.parse(readFileSync(f, "utf8"));
  const hex = j?.deployedBytecode?.object;
  if (!hex || hex === "0x") continue;
  checked++;
  const evm = j?.metadata?.settings?.evmVersion;
  if (evm && evm !== "shanghai" && evm !== "paris" && evm !== "london") {
    bad++; console.error(`✗ ${f}: compiled for evmVersion ${evm}`); continue;
  }
  const hits = scan(hex, j?.deployedBytecode?.sourceMap);
  if (hits.length) { bad++; console.error(`✗ ${f}: ${hits.slice(0, 5).join(", ")}`); }
}
if (bad) { console.error(`${bad} artifact(s) use post-Shanghai opcodes`); process.exit(1); }
console.log(`✓ ${checked} artifacts are Shanghai-safe`);
