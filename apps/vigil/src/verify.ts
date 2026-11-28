import { spawn } from "node:child_process";
import { keccak256, type Address, type Hex, type PublicClient } from "viem";

/**
 * Source verification without an explorer. Aevum's Blockscout can't verify contracts yet, so Vigil recompiles the
 * submitted source with the stated settings and compares the runtime bytecode with what is deployed (immutable
 * slots masked, CBOR metadata stripped). A match means the analysis is of the code that actually runs.
 */
export interface VerifyRequest {
  address: Address;
  /** file name -> content. A single-file contract can use { "Contract.sol": source }. */
  sources: Record<string, string>;
  contractName: string;
  compilerVersion?: string; // default 0.8.24
  optimizer?: { enabled: boolean; runs: number };
  viaIR?: boolean;
  evmVersion?: string; // default shanghai
  remappings?: string[];
}

export interface VerifiedSource {
  address: Address;
  codehash: Hex;
  contractName: string;
  compilerVersion: string;
  settings: Record<string, unknown>;
  source: string; // flattened for analysis
  verifiedAt: string;
}

type SolcOut = {
  errors?: { severity: string; formattedMessage: string }[];
  contracts?: Record<string, Record<string, { evm: { deployedBytecode: { object: string; immutableReferences?: Record<string, { start: number; length: number }[]> } } }>>;
};

async function compileStandardJson(input: object, version: string): Promise<SolcOut> {
  const native = process.env.SOLC_PATH;
  if (native) {
    return new Promise((resolve, reject) => {
      const p = spawn(native, ["--standard-json"]);
      let out = "";
      let err = "";
      const t = setTimeout(() => {
        p.kill("SIGKILL");
        reject(new Error("solc timeout"));
      }, 120_000);
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.on("close", () => {
        clearTimeout(t);
        try {
          resolve(JSON.parse(out) as SolcOut);
        } catch {
          reject(new Error(err.slice(0, 300) || "solc returned no JSON"));
        }
      });
      p.stdin.end(JSON.stringify(input));
    });
  }
  const mod = (await import("solc")) as unknown as { default?: SolcJs } & SolcJs;
  const solc = (mod.default ?? mod) as SolcJs;
  const have = solc.version().split("+")[0];
  if (have !== version) throw new Error(`This server compiles with solc ${have}; set SOLC_PATH for ${version}`);
  return JSON.parse(solc.compile(JSON.stringify(input))) as SolcOut;
}
type SolcJs = { version(): string; compile(input: string): string };

function stripMetadata(hex: string): string {
  if (hex.length < 4) return hex;
  const len = parseInt(hex.slice(-4), 16);
  const cut = (len + 2) * 2;
  return len > 0 && len < 200 && cut < hex.length ? hex.slice(0, hex.length - cut) : hex;
}

function mask(hex: string, refs: { start: number; length: number }[]): string {
  let h = hex;
  for (const r of refs) h = h.slice(0, r.start * 2) + "00".repeat(r.length) + h.slice((r.start + r.length) * 2);
  return h;
}

export async function verifySource(client: PublicClient, req: VerifyRequest): Promise<VerifiedSource> {
  const version = req.compilerVersion ?? "0.8.24";
  const settings = {
    optimizer: req.optimizer ?? { enabled: true, runs: 200 },
    viaIR: req.viaIR ?? false,
    evmVersion: req.evmVersion ?? "shanghai",
    remappings: (req.remappings ?? []).filter((r) => typeof r === "string" && r.length < 200).slice(0, 20),
    outputSelection: { "*": { "*": ["evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } },
  };
  const total = Object.values(req.sources).reduce((n, s) => n + Buffer.byteLength(s), 0);
  if (total > 1_000_000) throw new Error("Sources are larger than 1 MB");
  const out = await compileStandardJson({ language: "Solidity", sources: Object.fromEntries(Object.entries(req.sources).map(([k, v]) => [k, { content: v }])), settings }, version);
  const errs = (out.errors ?? []).filter((e) => e.severity === "error");
  if (errs.length) throw new Error(`Compile failed: ${errs[0]!.formattedMessage.slice(0, 300)}`);
  let compiled: { object: string; immutableReferences?: Record<string, { start: number; length: number }[]> } | undefined;
  for (const file of Object.values(out.contracts ?? {})) if (file[req.contractName]) compiled = file[req.contractName]!.evm.deployedBytecode;
  if (!compiled) throw new Error(`Contract ${req.contractName} not found in the sources`);

  const onchain = await client.getCode({ address: req.address });
  if (!onchain || onchain === "0x") throw new Error("No contract code at that address");
  const refs = Object.values(compiled.immutableReferences ?? {}).flat();
  const a = stripMetadata(mask(compiled.object.toLowerCase(), refs));
  const b = stripMetadata(mask(onchain.slice(2).toLowerCase(), refs));
  if (a !== b) throw new Error("The compiled bytecode doesn't match the deployed code. Check the compiler version and settings (optimizer runs, viaIR, evmVersion).");
  return {
    address: req.address,
    codehash: keccak256(onchain),
    contractName: req.contractName,
    compilerVersion: version,
    settings: { optimizer: settings.optimizer, viaIR: settings.viaIR, evmVersion: settings.evmVersion },
    source: Object.entries(req.sources).length === 1 ? Object.values(req.sources)[0]! : Object.entries(req.sources).map(([n, s]) => `// ---- ${n}\n${s}`).join("\n\n"),
    verifiedAt: new Date().toISOString(),
  };
}
