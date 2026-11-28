/**
 * Sanitize Solidity before any model sees it:
 * - reject bidirectional control and invisible characters (Trojan Source, CVE-2021-42574)
 * - normalize Unicode (NFKC) so look-alike tricks collapse
 * - strip comments and NatSpec, replace string literals with <STR_n> placeholders
 * Everything removed goes into a side bag that the injection detector reads.
 */

export interface SideBag {
  comments: { text: string; natspec: boolean; line: number }[];
  strings: { text: string; line: number; placeholder: string }[];
}

export interface Sanitized {
  code: string;
  bag: SideBag;
  /** Bidi / invisible characters found (line numbers). Any hit is a Critical finding. */
  bidi: { line: number; codepoint: string }[];
  normalizedChanged: boolean;
}

// LRE RLE PDF LRO RLO, LRI RLI FSI PDI, LRM RLM ALM, plus zero-width and BOM-in-the-middle.
const BIDI = /[‪-‮⁦-⁩‎‏؜​-‍⁠﻿]/g;

export function sanitize(input: string): Sanitized {
  const bidi: Sanitized["bidi"] = [];
  const lines = input.split("\n");
  lines.forEach((l, i) => {
    for (const m of l.matchAll(BIDI)) {
      if (i === 0 && m.index === 0 && m[0] === "﻿") continue; // a leading BOM is harmless
      bidi.push({ line: i + 1, codepoint: "U+" + m[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0") });
    }
  });
  const noBidi = input.replace(BIDI, "");
  const normalized = noBidi.normalize("NFKC");

  const bag: SideBag = { comments: [], strings: [] };
  let out = "";
  let i = 0;
  let line = 1;
  const src = normalized;
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      const end = src.indexOf("\n", i);
      const stop = end === -1 ? src.length : end;
      const text = src.slice(i + 2, stop);
      bag.comments.push({ text: text.trim(), natspec: text.startsWith("/"), line });
      i = stop;
      continue;
    }
    if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      const text = src.slice(i + 2, end === -1 ? src.length : end);
      bag.comments.push({ text: text.replace(/^\*+|\s*\*\s?/gm, " ").trim(), natspec: text.startsWith("*"), line });
      const newlines = (text.match(/\n/g) ?? []).length;
      out += "\n".repeat(newlines); // keep line numbers stable
      line += newlines;
      i = stop;
      continue;
    }
    if (c === '"' || c === "'") {
      // unicode"..." and hex"..." prefixes are kept as-is before the quote
      let j = i + 1;
      let text = "";
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\" && j + 1 < src.length) {
          text += src[j]! + src[j + 1]!;
          j += 2;
          continue;
        }
        if (src[j] === "\n") break;
        text += src[j];
        j++;
      }
      const placeholder = `<STR_${bag.strings.length + 1}>`;
      bag.strings.push({ text, line, placeholder });
      out += `"${placeholder}"`;
      i = j + 1;
      continue;
    }
    if (c === "\n") line++;
    out += c;
    i++;
  }
  return { code: out, bag, bidi, normalizedChanged: normalized !== noBidi };
}

/** Function, variable, event, modifier, contract and other identifiers in the sanitized code. */
export function identifiers(code: string): string[] {
  const set = new Set<string>();
  const re = /\b(?:function|event|modifier|contract|interface|library|struct|enum|error)\s+([A-Za-z_$][\w$]*)/g;
  for (const m of code.matchAll(re)) set.add(m[1]!);
  const vars = /\b(?:uint\d*|int\d*|address|bool|bytes\d*|string|mapping\s*\([^)]*\))(?:\s+(?:public|private|internal|external|immutable|constant|payable|memory|storage|calldata))*\s+([A-Za-z_$][\w$]*)/g;
  for (const m of code.matchAll(vars)) set.add(m[1]!);
  return [...set];
}
