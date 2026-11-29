"use client";
import { useEffect, useRef, useState } from "react";
import { formatUsd } from "@quaestor/aevum";

export interface AskField {
  name: string;
  label: string;
  placeholder?: string;
  value?: string;
}
export interface AskSpec {
  title: string;
  body?: string;
  fields: AskField[];
  confirm?: string;
  danger?: boolean;
}
export interface Toast {
  id: string;
  key?: string;
  kind: "pending" | "ok" | "err";
  title: string;
  body?: string;
  href?: string;
}

const X = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style={{ fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" }}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** A small dialog in the design's style for the few owner actions that need input. */
export function FormModal({ spec, onClose }: { spec: AskSpec | null; onClose: (v: Record<string, string> | null) => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!spec) return;
    setVals(Object.fromEntries(spec.fields.map((f) => [f.name, f.value ?? ""])));
    setTimeout(() => first.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spec, onClose]);
  if (!spec) return null;
  return (
    <div className="q" style={{ background: "transparent" }}>
      <div role="dialog" aria-modal="true" aria-label={spec.title} className="q-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose(null)}>
        <form
          className="q-sheet"
          style={{ width: "min(100%, 480px)", padding: 28 }}
          onSubmit={(e) => {
            e.preventDefault();
            onClose(vals);
          }}
        >
          <h2 className="h-m" style={{ fontSize: 26 }}>{spec.title}</h2>
          {spec.body ? <p className="mut" style={{ fontSize: 14.5, lineHeight: 1.6, margin: "10px 0 0" }}>{spec.body}</p> : null}
          {spec.fields.map((f, i) => (
            <div className="fld" key={f.name} style={{ marginTop: 18 }}>
              <label htmlFor={`ask-${f.name}`}>{f.label}</label>
              <input id={`ask-${f.name}`} ref={i === 0 ? first : undefined} className="inp" placeholder={f.placeholder} value={vals[f.name] ?? ""} onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })} />
            </div>
          ))}
          <div style={{ display: "flex", gap: 10, marginTop: 26, justifyContent: "flex-end" }}>
            <button className="btn btn-g" type="button" onClick={() => onClose(null)}>Cancel</button>
            <button className={`btn ${spec.danger ? "btn-d" : "btn-p"}`} type="submit">{spec.confirm ?? "Continue"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Transaction status: submitted, confirmed or failed, with a plain reason and an explorer link. */
export function Toasts({ toasts, onClose }: { toasts: Toast[]; onClose: (id: string) => void }) {
  if (!toasts.length) return null;
  return (
    <div className="q" style={{ background: "transparent" }}>
      <div role="status" aria-live="polite" style={{ position: "fixed", right: 16, bottom: 16, zIndex: 96, display: "flex", flexDirection: "column", gap: 10, width: "min(380px, calc(100vw - 32px))" }}>
        {toasts.map((t) => (
          <div key={t.id} className="q-pop q-toast">
            <span className={`dot ${t.kind === "err" ? "blk" : t.kind === "pending" ? "rev live" : ""}`} style={{ marginTop: 6, flex: "none" }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{t.title}</div>
              {t.body ? <div className="mut" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 2 }}>{t.body}</div> : null}
              {t.href ? (
                <a href={t.href} target="_blank" rel="noreferrer" className="mono" style={{ fontSize: 11.5, color: "var(--acc)", display: "inline-block", marginTop: 6 }}>
                  Explorer · tx ↗
                </a>
              ) : null}
            </div>
            <button type="button" className="q-x" aria-label="Dismiss" onClick={() => onClose(t.id)}>
              <X />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Deterministic two-tone avatar from an address. */
function hue(addr: string) {
  let h = 0;
  for (let i = 2; i < addr.length; i++) h = (h * 31 + addr.charCodeAt(i)) % 360;
  return h;
}

/** The account sheet behind the wallet button: balances, network, copy, explorer, disconnect. */
export function WalletMenu(p: {
  open: boolean;
  address: string;
  wallet: string;
  wrongChain: boolean;
  chainName: string;
  explorer: string;
  balance?: string;
  vault?: string;
  onSwitch: () => void;
  onDisconnect: () => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { open, onClose } = p;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (box.current?.contains(t) || t.closest?.("[data-wallet-btn]")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open, onClose]);
  if (!open) return null;
  const h = hue(p.address.toLowerCase());
  const short = p.address ? `${p.address.slice(0, 6)}…${p.address.slice(-4)}` : "";
  const usd = (v?: string) => (v == null ? "…" : formatUsd(BigInt(v)));
  return (
    <div className="q" style={{ background: "transparent" }}>
      <div ref={box} role="dialog" aria-label="Wallet" className="q-pop q-wmenu">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span aria-hidden="true" className="q-ava" style={{ background: `conic-gradient(from 210deg, hsl(${h} 70% 62%), hsl(${(h + 70) % 360} 75% 55%), hsl(${(h + 160) % 360} 70% 60%), hsl(${h} 70% 62%))` }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="mono" style={{ fontSize: 15, fontWeight: 500, letterSpacing: "-.01em" }}>{short}</div>
            <div className="mut" style={{ fontSize: 12.5, marginTop: 2 }}>Connected with {p.wallet}</div>
          </div>
          <button type="button" className="q-x" aria-label="Close" onClick={p.onClose}>
            <X />
          </button>
        </div>

        <div className="q-wbal">
          <div>
            <div className="lab">Wallet</div>
            <div className="q-wv">{usd(p.balance)}<small> tUSD8</small></div>
          </div>
          <div>
            <div className="lab">In vault</div>
            <div className="q-wv">{usd(p.vault)}<small> tUSD8</small></div>
          </div>
        </div>

        <div className={`q-wnet ${p.wrongChain ? "bad" : ""}`}>
          <span className={`dot ${p.wrongChain ? "rev" : ""}`} style={{ width: 7, height: 7 }} />
          <span style={{ flex: 1, fontSize: 13.5 }}>{p.wrongChain ? "Wrong network" : p.chainName}</span>
          {p.wrongChain ? (
            <button type="button" className="btn btn-a btn-s" onClick={p.onSwitch}>Switch to Aevum</button>
          ) : (
            <span className="chip ok"><i />Live</span>
          )}
        </div>

        <div className="q-wact">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(p.address);
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></svg>
            {copied ? "Copied" : "Copy address"}
          </button>
          <a href={`${p.explorer}/address/${p.address}`} target="_blank" rel="noreferrer">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" /></svg>
            View on explorer
          </a>
          <button type="button" className="dng" onClick={p.onDisconnect}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" /></svg>
            Disconnect
          </button>
        </div>
      </div>
    </div>
  );
}
