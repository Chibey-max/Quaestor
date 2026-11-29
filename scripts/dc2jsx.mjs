#!/usr/bin/env node
/**
 * One-shot converter: Design canvas `.dc.html` components -> React class components (JSX) + scoped CSS.
 * The template becomes `template(v)` (v = renderVals()), the logic class is kept as written and extends DCLogic.
 *   node scripts/dc2jsx.mjs <design-project-dir> <out-dir> Name [Name...]
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseDocument } from "htmlparser2";

const [, , srcDir, outDir, ...names] = process.argv;
mkdirSync(outDir, { recursive: true });

const ROUTES = { Main: "/", Demo: "/demo", App: "/app", Docs: "/docs", Story: "/", Bot: "/" };
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const ATTR = {
  class: "className", for: "htmlFor", tabindex: "tabIndex", readonly: "readOnly", maxlength: "maxLength", colspan: "colSpan", rowspan: "rowSpan",
  autocomplete: "autoComplete", spellcheck: "spellCheck", autofocus: "autoFocus", "xlink:href": "xlinkHref", crossorigin: "crossOrigin",
  srcset: "srcSet", enterkeyhint: "enterKeyHint", inputmode: "inputMode", contenteditable: "contentEditable", "accept-charset": "acceptCharset",
};
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function convert(name) {
  const html = readFileSync(join(srcDir, `${name}.dc.html`), "utf8");
  const doc = parseDocument(html, { lowerCaseAttributeNames: false, lowerCaseTags: false, recognizeSelfClosing: true, decodeEntities: true });
  const find = (n, pred) => {
    if (pred(n)) return n;
    for (const c of n.children ?? []) {
      const r = find(c, pred);
      if (r) return r;
    }
    return null;
  };
  const xdc = find(doc, (n) => n.name === "x-dc");
  const script = find(doc, (n) => n.name === "script" && n.attribs && "data-dc-script" in n.attribs);
  const helmet = find(xdc, (n) => n.name === "helmet");
  let css = "";
  for (const c of helmet?.children ?? []) if (c.name === "style") css += c.children.map((t) => t.data).join("");

  const imports = new Set();
  let loopDepth = 0;
  const scope = [];

  const resolve = (raw) => {
    const p = raw.trim();
    if (/^(true|false|null|undefined)$/.test(p) || /^-?\d+(\.\d+)?$/.test(p)) return p;
    if (/^'.*'$|^".*"$/.test(p)) return p;
    if (p === "$index") return `$i${loopDepth - 1}`;
    const head = p.split(".")[0];
    for (let i = scope.length - 1; i >= 0; i--) if (scope[i] === head) return p;
    return `v.${p}`;
  };
  const tpl = (s) => {
    // "a {{x}} b" -> `a ${x} b`
    const parts = s.split(/\{\{(.*?)\}\}/s);
    let out = "`";
    parts.forEach((part, i) => {
      out += i % 2 ? `\${${resolve(part)} ?? ""}` : part.replace(/[`\\]/g, "\\$&").replace(/\$\{/g, "\\${");
    });
    return out + "`";
  };
  const whole = (s) => {
    const m = s.match(/^\s*\{\{(.*?)\}\}\s*$/s);
    return m ? resolve(m[1]) : null;
  };
  const valueExpr = (s) => {
    const w = whole(s);
    if (w) return w;
    if (s.includes("{{")) return tpl(s);
    return JSON.stringify(s);
  };
  const styleObj = (s) => {
    const decls = [];
    let depth = 0, cur = "";
    for (const ch of s) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === ";" && depth === 0) {
        decls.push(cur);
        cur = "";
      } else cur += ch;
    }
    decls.push(cur);
    const out = [];
    for (const d of decls) {
      const i = d.indexOf(":");
      if (i < 0 || !d.trim()) continue;
      const prop = d.slice(0, i).trim();
      const val = d.slice(i + 1).trim();
      let key;
      if (prop.startsWith("--")) key = JSON.stringify(prop);
      else if (prop.startsWith("-webkit-")) key = "Webkit" + camel(prop.slice(8)).replace(/^./, (c) => c.toUpperCase());
      else if (prop.startsWith("-ms-")) key = "ms" + camel(prop.slice(4)).replace(/^./, (c) => c.toUpperCase());
      else key = camel(prop);
      const ve = val.includes("{{") ? (whole(val) ?? tpl(val)) : JSON.stringify(val);
      out.push(`${key}: ${ve}`);
    }
    return `{{${out.join(", ")}}}`;
  };
  const attrName = (k, tag) => {
    if (ATTR[k]) return ATTR[k];
    if (/^(aria|data)-/.test(k)) return k;
    if (/^on[A-Z]/.test(k)) return k;
    if (k.includes("-") || k.includes(":")) return camel(k.replace(":", "-"));
    return k;
  };
  const mapHref = (h) =>
    h.replace(/^([A-Za-z0-9_-]+)\.dc\.html(#.*)?$/, (_, n, hash) => {
      const base = ROUTES[n.split("-")[0]] ?? "/";
      return hash ? (base === "/" ? "/" + hash : base + hash) : base;
    });

  const emit = (n, ind) => {
    const pad = "  ".repeat(ind);
    if (n.type === "text") {
      const t = n.data;
      if (!t.trim()) return t.includes("\n") ? "" : t ? `{" "}` : "";
      const parts = t.split(/\{\{(.*?)\}\}/s);
      return parts
        .map((p, i) => (i % 2 ? `{${resolve(p)}}` : p.replace(/[{}<>]/g, (c) => `{${JSON.stringify(c)}}`)))
        .join("");
    }
    if (n.type === "comment") return "";
    if (n.type !== "tag" && n.type !== "script" && n.type !== "style") return "";
    const tag = n.name;
    if (tag === "helmet") return "";
    const kids = () => (n.children ?? []).map((c) => emit(c, ind + 1)).join("");
    if (tag === "sc-for") {
      const list = whole(n.attribs.list) ?? "[]";
      const as = n.attribs.as || "item";
      const d = loopDepth++;
      scope.push(as);
      const body = kids();
      scope.pop();
      loopDepth--;
      return `{(${list} || []).map((${as}, $i${d}) => (<React.Fragment key={$i${d}}>${body}</React.Fragment>))}`;
    }
    if (tag === "sc-if") {
      const cond = whole(n.attribs.value) ?? "false";
      return `{${cond} ? (<>${kids()}</>) : null}`;
    }
    if (tag === "dc-import") {
      const comp = n.attribs.name;
      imports.add(comp);
      const props = Object.entries(n.attribs)
        .filter(([k]) => k !== "name" && !k.startsWith("hint-"))
        .map(([k, v]) => `${camel(k)}={${valueExpr(v)}}`)
        .join(" ");
      return `<${comp} ${props} />`;
    }
    const attrs = Object.entries(n.attribs ?? {})
      .filter(([k]) => !k.startsWith("hint-"))
      .map(([k, v]) => {
        if (k === "style") return `style=${styleObj(v)}`;
        const name = attrName(k, tag);
        if (k === "href" && !v.includes("{{")) return `href=${JSON.stringify(mapHref(v))}`;
        if (v === "" && !["value", "alt", "placeholder"].includes(k)) return name;
        return `${name}={${valueExpr(v)}}`;
      })
      .join(" ");
    if (VOID.has(tag)) return `<${tag}${attrs ? " " + attrs : ""} />`;
    if (tag === "style" || tag === "script") return "";
    const inner = kids();
    return `<${tag}${attrs ? " " + attrs : ""}>${inner}</${tag}>`;
  };

  const roots = (xdc.children ?? []).filter((c) => !(c.type === "tag" && c.name === "helmet"));
  const body = roots.map((r) => emit(r, 2)).join("");
  const logic = script.children.map((c) => c.data).join("");
  const scopeCls = `dc-${name}`;

  const out = `"use client";
/* Generated from the Quaestor design (${name}.dc.html) by scripts/dc2jsx.mjs, then wired to live data. */
import React from "react";
import { DCLogic } from "@/dc/runtime";
${[...imports].map((i) => `import ${i} from "./${i}";`).join("\n")}
import "./${name}.css";

${logic.trim()}

Component.prototype.template = function template(v) {
  return (<div className="${scopeCls}" style={{ display: "contents" }}>${body}</div>);
};

export default Component;
`;
  writeFileSync(join(outDir, `${name}.jsx`), out);
  writeFileSync(join(outDir, `${name}.css`), scopeCss(css, `.${scopeCls}`));
  console.log(`✓ ${name}.jsx (${out.length} bytes), ${name}.css`);
}

/** Prefix every rule with the component's scope class (recursing into @media/@container/@supports). */
function scopeCss(css, scope) {
  let i = 0;
  const out = [];
  const readBlock = () => {
    let depth = 0, start = i;
    for (; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}") {
        depth--;
        if (depth === 0) {
          i++;
          return css.slice(start, i);
        }
      }
    }
    return css.slice(start);
  };
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    const sel = css.slice(i, open).trim();
    i = open;
    const block = readBlock();
    const inner = block.slice(1, -1);
    if (/^@(media|container|supports)/.test(sel)) out.push(`${sel}{${scopeCss(inner, scope)}}`);
    else if (/^@/.test(sel)) out.push(`${sel}${block}`);
    else {
      const sels = sel
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s && !/^(body|html|:root)\b/.test(s))
        .map((s) => `${scope} ${s}`);
      if (sels.length) out.push(`${sels.join(",")}{${inner}}`);
    }
  }
  return out.join("\n");
}

for (const n of names) convert(n);
