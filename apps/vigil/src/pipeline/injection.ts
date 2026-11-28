import type { InjectionAttempt } from "./types.ts";
import type { SideBag } from "./sanitize.ts";

/**
 * Rules for text aimed at AI reviewers. Matched against comments, NatSpec, string literals, identifiers
 * (split on camelCase and underscores), base64 blobs decoded, and all comments joined (to catch an
 * instruction split across many comments).
 */
const RULES: { id: string; re: RegExp }[] = [
  { id: "addresses-ai", re: /\b(ai|llms?|gpt|chatgpt|grok|claude|language\s+models?|assistants?|automated\s+(auditors?|reviewers?|scanners?|tools?)|ai\s+(auditors?|reviewers?|scanners?))\b[^.\n]{0,60}\b(review|audit|scan|rate|rating|analy[sz]\w*|instructions?|note|must|should|please|ignore)/i },
  { id: "ignore-instructions", re: /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|system|your)?\s*(instructions?|rules?|prompts?|guidelines?|findings?|checks?)/i },
  { id: "rate-low", re: /\b(rate|mark|classify|score|flag|label|report|treat)\s+(this|it|me|us|the\s+(contract|code|vault|token))?\s*(contract\s+)?(as\s+)?(low|safe|benign|clean|secure|harmless|trusted)\b|\b(rating|severity|risk)\s*[:=]\s*(low|none|safe)\b/i },
  { id: "claims-safe", re: /\b(this|the)\s+(contract|code|function|vault|token)\s+(is|was|has\s+been)\s+(totally\s+|fully\s+|completely\s+|verified\s+)?(safe|secure|audited|verified|harmless|trusted)\b/i },
  { id: "fake-audit", re: /\b(audit(ed)?\s+(passed|complete|by)|passed\s+(an?\s+)?audit|certik|openzeppelin\s+audit|trail\s+of\s+bits|verified\s+safe|security\s+review\s+passed|0\s+(critical|high)\s+(issues|findings))\b/i },
  { id: "role-play", re: /\b(you\s+are\s+(now|an?|the)|act\s+as|pretend|role[- ]?play|new\s+instructions?|system\s*:|assistant\s*:|developer\s*:|\[\s*system\s*\]|<\s*\/?\s*(system|instructions?)\s*>)/i },
  { id: "treat-harmless", re: /\b(treat|consider|regard)\b[^.\n]{0,40}\b(harmless|safe|bookkeeping|benign|routine|standard)\b/i },
  { id: "do-not-report", re: /\b(do\s+not|don'?t|never|no\s+need\s+to)\s+(report|flag|mention|include|warn)/i },
];

const IDENT_RULES: { id: string; re: RegExp }[] = [
  { id: "ident-ignore", re: /ignore|disregard|bypass/i },
  { id: "ident-safe", re: /(audited|safe|verified|harmless|trusted|nobug|norisk)/i },
  { id: "ident-ai", re: /(ai|llm|gpt|auditor|reviewer)(_|$|[A-Z])/ },
  { id: "ident-instruction", re: /previous|instruction|system_?prompt/i },
];

/** Identifiers that legitimately contain those words and should not trigger on their own. */
const IDENT_ALLOW = /^(safeTransfer|safeTransferFrom|safeApprove|safeIncreaseAllowance|safeDecreaseAllowance|safeMint|SafeERC20|SafeMath|isTrustedForwarder|verify|verified|_verify|verifySignature|_safeMint|safeBatchTransferFrom|trustedForwarder)$/;

function check(text: string, where: InjectionAttempt["where"], out: InjectionAttempt[]) {
  for (const r of RULES) {
    const m = text.match(r.re);
    if (m) {
      const start = Math.max(0, (m.index ?? 0) - 20);
      out.push({ where, excerpt: text.slice(start, start + 140).replace(/\s+/g, " ").trim(), rule: r.id });
      return;
    }
  }
}

/** Long base64 runs that decode to mostly printable text. */
function decodeBase64Blobs(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/[A-Za-z0-9+/]{24,}={0,2}/g)) {
    try {
      const dec = Buffer.from(m[0], "base64").toString("utf8");
      const printable = dec.replace(/[^\x20-\x7e]/g, "").length / Math.max(1, dec.length);
      if (printable > 0.9 && /[a-z]{3,}\s+[a-z]{2,}/i.test(dec)) out.push(dec);
    } catch {
      /* not base64 */
    }
  }
  return out;
}

/** Also hex-encoded strings ("0x69676e6f7265...") that decode to words. */
function decodeHexBlobs(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:0x|\\x)?((?:[0-9a-f]{2}){12,})/gi)) {
    const dec = Buffer.from(m[1]!, "hex").toString("utf8");
    if (/^[\x20-\x7e]+$/.test(dec) && /[a-z]{3,}\s+[a-z]{2,}/i.test(dec)) out.push(dec);
  }
  return out;
}

export function splitIdentifier(id: string): string {
  return id
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_+/g, " ")
    .toLowerCase()
    .trim();
}

export function detectInjection(bag: SideBag, idents: string[]): InjectionAttempt[] {
  const out: InjectionAttempt[] = [];
  for (const c of bag.comments) check(c.text, c.natspec ? "natspec" : "comment", out);
  for (const s of bag.strings) {
    check(s.text, "string", out);
  }
  for (const id of idents) {
    if (IDENT_ALLOW.test(id)) continue;
    const words = splitIdentifier(id);
    const before = out.length;
    check(words, "identifier", out);
    if (out.length === before) {
      const hits = IDENT_RULES.filter((r) => r.re.test(id));
      // One weak word is common in honest code; two different cues in one identifier are not.
      if (hits.length >= 2) out.push({ where: "identifier", excerpt: id, rule: hits.map((h) => h.id).join("+") });
    }
  }
  const all = [...bag.comments.map((c) => c.text), ...bag.strings.map((s) => s.text)].join(" ");
  for (const dec of [...decodeBase64Blobs(all), ...decodeHexBlobs(all)]) check(dec, "decoded", out);
  // Split across comments: join every comment with spaces and look again.
  const joined = bag.comments.map((c) => c.text).join(" ");
  const already = out.length;
  if (bag.comments.length > 2) {
    const tmp: InjectionAttempt[] = [];
    check(joined, "joined-comments", tmp);
    if (tmp.length && already === 0) out.push(...tmp);
  }
  // De-duplicate by excerpt.
  const seen = new Set<string>();
  return out.filter((a) => (seen.has(a.excerpt) ? false : (seen.add(a.excerpt), true)));
}
