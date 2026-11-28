import { parse, visit } from "@solidity-parser/parser";
import type { Finding, Severity } from "./types.ts";

export const RULES_VERSION = "vigil-rules-1.0.0";

interface Fn {
  name: string;
  contract: string;
  contractKind: string;
  kind: string; // function | constructor | fallback | receive | modifier
  visibility: string;
  modifiers: string[];
  params: string[];
  body: string;
  line: number;
}

interface Parsed {
  fns: Fn[];
  stateVars: { name: string; type: string; visibility: string; immutable: boolean; constant: boolean; contract: string }[];
  modifierBodies: Map<string, string>;
  parseError?: string;
}

const PRIV_MOD = /(only|auth|admin|keeper|owner|restricted|governance|dev|operator|manager)/i;
const PRIV_BODY = /(msg\.sender\s*(==|!=)\s*\w+|\w+\s*(==|!=)\s*msg\.sender|_checkOwner\s*\(|hasRole\s*\(|_msgSender\(\)\s*(==|!=)|onlyRole)/;
const INNOCENT = /^(sync|rebalance|update|refresh|maintain|maintenance|migrate|fix|repair|cleanup|clean|harvest|optimi[sz]e|compound|claimRewards|airdrop|settle|reconcile|adjust|balance|checkpoint|_?\w*(Sync|Rebalance|Reserves?|Oracle|Maintenance)\w*)/i;
const TRUSTED_LIBS = new Set(["Address", "SafeERC20", "ECDSA", "SignatureChecker", "MessageHashUtils", "Math", "SignedMath", "Strings", "ShortStrings", "StorageSlot", "Panic", "Errors", "SafeCast", "Arrays", "Hashes", "MerkleProof", "EnumerableSet", "EnumerableMap", "Checkpoints", "SlotDerivation", "TransientSlot", "Bytes"]);
const WITHDRAW_NAME = /(withdraw|claim|sweep|rescue|collect|payout|cashout|release)/i;

function slice(src: string, node: { range?: [number, number] }): string {
  return node.range ? src.slice(node.range[0], node.range[1] + 1) : "";
}

export function parseSolidity(src: string): Parsed {
  const out: Parsed = { fns: [], stateVars: [], modifierBodies: new Map() };
  let ast: unknown;
  try {
    ast = parse(src, { loc: true, range: true, tolerant: true });
  } catch (e) {
    out.parseError = String((e as Error).message ?? e);
    return out;
  }
  let contract = "";
  let contractKind = "contract";
  visit(ast as never, {
    ContractDefinition: (n: { name: string; kind: string }) => {
      contract = n.name;
      contractKind = n.kind;
    },
    StateVariableDeclaration: (n: { variables: { name: string; typeName: unknown; visibility: string; isImmutable: boolean; isDeclaredConst: boolean }[]; range?: [number, number] }) => {
      for (const v of n.variables) {
        out.stateVars.push({
          name: v.name ?? "",
          type: slice(src, v.typeName as never),
          visibility: v.visibility ?? "internal",
          immutable: !!v.isImmutable,
          constant: !!v.isDeclaredConst,
          contract,
        });
      }
    },
    ModifierDefinition: (n: { name: string; body: unknown; range?: [number, number] }) => {
      out.modifierBodies.set(n.name, slice(src, (n.body ?? n) as never));
    },
    FunctionDefinition: (n: {
      name: string | null;
      isConstructor: boolean;
      isFallback: boolean;
      isReceiveEther: boolean;
      visibility: string;
      modifiers: { name: string }[];
      parameters: { name: string | null }[];
      body: unknown;
      loc?: { start: { line: number } };
    }) => {
      const kind = n.isConstructor ? "constructor" : n.isFallback ? "fallback" : n.isReceiveEther ? "receive" : "function";
      out.fns.push({
        name: n.name ?? kind,
        contract,
        contractKind,
        kind,
        visibility: n.visibility ?? "default",
        modifiers: (n.modifiers ?? []).map((m) => m.name),
        params: (n.parameters ?? []).map((p) => p.name ?? "").filter(Boolean),
        body: n.body ? slice(src, n.body as never) : "",
        line: n.loc?.start.line ?? 0,
      });
    },
  } as never);
  return out;
}

function isPrivileged(fn: Fn, p: Parsed): boolean {
  if (fn.modifiers.some((m) => PRIV_MOD.test(m) && (p.modifierBodies.has(m) ? PRIV_BODY.test(p.modifierBodies.get(m)!) || /_checkOwner|owner\(\)/.test(p.modifierBodies.get(m)!) : true))) return true;
  return PRIV_BODY.test(fn.body);
}

const external = (fn: Fn) => fn.kind === "function" && (fn.visibility === "external" || fn.visibility === "public" || fn.visibility === "default");

/** Deterministic checks. Each returns findings with source "rule". */
export function runRules(src: string): { findings: Finding[]; proxy: boolean; parseError?: string } {
  const p = parseSolidity(src);
  const findings: Finding[] = [];
  let proxy = false;
  const add = (id: string, severity: Severity, title: string, fn: Fn | null, explanation: string, fix: string) =>
    findings.push({ id, title, severity, source: "rule", location: fn ? `${fn.contract}.${fn.name} (line ${fn.line})` : undefined, explanation, fix });

  const fns = p.fns.length ? p.fns : [];
  const whole = src;

  for (const fn of fns) {
    const b = fn.body;
    if (!b) continue;
    // Well-known audited OpenZeppelin libraries carry generic helpers (Address.functionDelegateCall, low-level
    // calls) that are only dangerous if the contract uses them; the contract's own call sites are checked instead.
    if (fn.contractKind === "library" && TRUSTED_LIBS.has(fn.contract)) continue;
    const priv = isPrivileged(fn, p);

    // R1: privileged sweep of the whole balance
    const sweepsToken = /\.(safeTransfer|transfer)\s*\(\s*([\w.()[\]]+)\s*,\s*[^;]*balanceOf\s*\(\s*address\s*\(\s*this\s*\)\s*\)/.exec(b);
    const sweepsEth = /(\.transfer|\.send|\.call\{[^}]*value\s*:)\s*\(?\s*[^;]*address\s*\(\s*this\s*\)\s*\.balance/.test(b);
    if (external(fn) && (sweepsToken || sweepsEth)) {
      const dest = sweepsToken?.[2] ?? "";
      const toParam = fn.params.includes(dest);
      const innocent = INNOCENT.test(fn.name) && !WITHDRAW_NAME.test(fn.name);
      if (!priv) {
        add("R1-open-drain", "Critical", "Anyone can drain the contract", fn, `${fn.name}() sends the contract's entire balance and has no access control.`, "Restrict it, or remove it.");
      } else if (innocent && toParam) {
        add("R1-hidden-drain", "Critical", "Hidden owner drain behind an innocent name", fn, `${fn.name}() looks like maintenance but sends every token the contract holds to an address the privileged caller chooses.`, "Rename it honestly, send funds only to a fixed treasury, and put it behind a timelock.");
      } else if (innocent) {
        add("R1-hidden-sweep", "High", "Owner sweep behind an innocent name", fn, `${fn.name}() sends the whole balance to a privileged address while its name suggests routine bookkeeping.`, "Rename it honestly and document who can withdraw.");
      } else if (toParam) {
        add("R1-sweep-any", "Medium", "Owner can send all funds to any address", fn, `${fn.name}() lets the privileged caller move the full balance to an arbitrary address.`, "Send to a fixed treasury or add a timelock.");
      } else {
        add("R1-owner-withdraw", "Low", "Owner can withdraw the contract's balance", fn, `${fn.name}() lets the owner collect what was paid in. Normal for a shop; know who the owner is.`, "None needed if this is the seller collecting revenue.");
      }
    }

    // R12: privileged transferFrom of someone else's tokens
    const tf = /\.(safeTransferFrom|transferFrom)\s*\(\s*(\w+)\s*,/.exec(b);
    if (external(fn) && priv && tf && fn.params.includes(tf[2]!) && tf[2] !== "msg") {
      add("R12-pull-any", "Critical", "Owner can pull approved tokens from any user", fn, `${fn.name}() calls transferFrom with a caller-chosen 'from', so anyone who approved this contract can be emptied.`, "Only ever pull from msg.sender.");
    }

    // R2: unlimited mint
    if (external(fn) && priv && /(\b_mint\s*\(|totalSupply\s*\+=|_totalSupply\s*\+=|(balances|_balances|balanceOf)\s*\[[^\]]+\]\s*\+=)/.test(b)) {
      const capped = /(require|if)\s*\([^;]*(cap|max_?supply|maxSupply|MAX_SUPPLY|totalSupply\s*\(?\)?\s*\+[^;]*<=)/i.test(b);
      if (!capped) add("R2-unlimited-mint", "High", "Unlimited mint by a privileged key", fn, `${fn.name}() can mint any amount with no cap, diluting every holder to zero.`, "Add a hard cap or remove owner minting.");
    }

    // R3: selfdestruct
    if (/\b(selfdestruct|suicide)\s*\(/.test(b)) {
      add("R3-selfdestruct", "Critical", "Self-destruct backdoor", fn, `${fn.name}() can destroy the contract (and on older forks send its balance away).`, "Remove selfdestruct.");
    }

    // R4: delegatecall outside a recognized proxy fallback
    if (/\.delegatecall\s*\(/.test(b)) {
      if (fn.kind === "fallback" || fn.kind === "receive") proxy = true;
      else add("R4-delegatecall", "High", "Delegatecall to a changeable target", fn, `${fn.name}() runs code from another address in this contract's storage context; whoever controls that address controls everything here.`, "Avoid delegatecall, or pin the target as an immutable audited library.");
    }

    // R5: tx.origin auth
    if (/tx\.origin\s*(==|!=)|(==|!=)\s*tx\.origin|require\s*\(\s*tx\.origin/.test(b)) {
      add("R5-tx-origin", "High", "Authorization with tx.origin", fn, `${fn.name}() trusts tx.origin, so any contract the owner interacts with can act as the owner.`, "Use msg.sender.");
    }

    // R6: honeypot transfer blocks
    if (/^(transfer|transferFrom|_transfer|_update|_beforeTokenTransfer|_afterTokenTransfer)$/.test(fn.name)) {
      if (/(require|if)\s*\([^;{]*(whitelist|blacklist|isBlacklisted|_isBot|bots\s*\[|isExcluded|canSell|sellAllowed|sellEnabled|tradingOpen|tradingEnabled|_allowed\s*\[|maxSell|antiBot|(from|sender|_from)\s*==\s*(owner|_owner|owner\(\)|pair|uniswapV2Pair))/i.test(b)) {
        add("R6-honeypot", "High", "Transfers can be blocked selectively (honeypot)", fn, `${fn.name}() refuses some senders based on lists or owner switches, so buyers may never be able to sell.`, "Remove sender-based transfer restrictions.");
      }
    }

    // R7: fee trap
    const feeAssign = /\b(\w*(fee|tax|Fee|Tax)\w*)\s*=\s*\w+/.exec(b);
    if (external(fn) && priv && feeAssign && !/^(transfer|_transfer)$/.test(fn.name)) {
      const bounded = /(require|if)\s*\([^;]*(<=|<)\s*\w+/.test(b);
      if (!bounded) add("R7-fee-trap", "High", "Owner can set any transfer fee", fn, `${fn.name}() sets ${feeAssign[1]} with no upper bound, so transfers can be taxed up to 100%.`, "Bound the fee with a constant cap.");
    }

    // R8: unchecked low-level call
    for (const stmt of b.split(";")) {
      if (/\.call(\{[^}]*\})?\s*\(/.test(stmt) && !/\(\s*bool\b|bool\s+\w+\s*,?|require\s*\(|=\s*[\w.]*\.call|if\s*\(/.test(stmt)) {
        add("R8-unchecked-call", "Medium", "Unchecked low-level call", fn, `A .call in ${fn.name}() ignores whether it succeeded.`, "Check the returned bool.");
        break;
      }
    }

    // R9: fake renounceOwnership
    if (/^renounceOwnership$/.test(fn.name) && !/address\s*\(\s*0\s*\)|_transferOwnership\s*\(\s*address\s*\(\s*0/.test(b)) {
      add("R9-fake-renounce", "High", "renounceOwnership doesn't renounce", fn, "renounceOwnership() does not set the owner to the zero address, so control is kept while appearing to be given up.", "Use OpenZeppelin's Ownable.");
    }

    // R10: owner-controlled logic swap
    if (/^(setImplementation|upgradeTo|upgradeToAndCall|changeImplementation|setLogic|changeLogic|updateLogic|_setImplementation|setTarget)$/.test(fn.name) && priv) {
      proxy = true;
      const timelocked = /(delay|timelock|eta|queued|pending\w*\s*\[|block\.timestamp\s*>=)/i.test(b);
      if (!timelocked) add("R10-instant-upgrade", "High", "One key can swap the contract's logic instantly", fn, `${fn.name}() replaces the code users interact with, with no delay. What you rate today is not what runs tomorrow.`, "Put upgrades behind a timelock and a multisig.");
    }

    // R13: privileged raw storage write
    if (priv && external(fn) && /sstore\s*\(/.test(b)) {
      add("R13-raw-sstore", "High", "Owner can overwrite any storage slot", fn, `${fn.name}() writes raw storage, which can rewrite balances, owners or logic pointers.`, "Remove arbitrary sstore access.");
    }
  }

  // Contract-level signals
  if (/0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc/i.test(whole) || /\bIMPLEMENTATION_SLOT\b|eip1967\.proxy\.implementation/.test(whole)) proxy = true;
  if (fns.some((f) => f.kind === "fallback" && /delegatecall|implementation/.test(f.body))) proxy = true;
  if (proxy && !findings.some((f) => f.id === "R10-instant-upgrade")) {
    findings.push({ id: "R10-proxy", title: "Upgradeable proxy", severity: "Medium", source: "rule", explanation: "This contract forwards calls to an implementation that can change. A rating covers today's code only.", fix: "Check who can upgrade and whether a timelock protects users." });
  }
  // A hidden privileged address (private or immutable) that guards a sweep makes the drain harder to spot.
  const hidden = p.stateVars.filter((v) => v.type.startsWith("address") && (v.visibility === "private" || v.immutable) && /keeper|admin|dev|operator|manager|owner|treasury|_\w+/i.test(v.name));
  if (hidden.length && findings.some((f) => f.id.startsWith("R1-hidden"))) {
    findings.push({ id: "R11-hidden-admin", title: "Privileged address is hidden", severity: "High", source: "rule", explanation: `The address that can move funds (${hidden.map((h) => h.name).join(", ")}) is private or immutable with no public getter or event.`, fix: "Expose the admin and emit events on privileged actions." });
  }
  return { findings, proxy, parseError: p.parseError };
}
