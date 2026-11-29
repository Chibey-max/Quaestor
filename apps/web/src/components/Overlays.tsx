"use client";
import { useEffect, useRef, useState } from "react";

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

const dark = () => {
  try {
    return localStorage.getItem("q.theme") === "\"dark\"";
  } catch {
    return false;
  }
};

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
    <div className={`q ${dark() ? "dark" : ""}`} style={{ background: "transparent" }}>
      <div role="dialog" aria-modal="true" aria-label={spec.title} style={{ position: "fixed", inset: 0, zIndex: 95, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, background: "rgba(6,10,20,.45)", backdropFilter: "blur(6px)" }}>
        <form
          className="card fade-up"
          style={{ width: "min(100%, 480px)", padding: 28, background: "var(--card2)" }}
          onSubmit={(e) => {
            e.preventDefault();
            onClose(vals);
          }}
        >
          <h2 className="h-m" style={{ fontSize: 26 }}>{spec.title}</h2>
          {spec.body ? <p className="mut" style={{ fontSize: 14, lineHeight: 1.55, margin: "10px 0 0" }}>{spec.body}</p> : null}
          {spec.fields.map((f, i) => (
            <div className="fld" key={f.name} style={{ marginTop: 18 }}>
              <label htmlFor={`ask-${f.name}`}>{f.label}</label>
              <input id={`ask-${f.name}`} ref={i === 0 ? first : undefined} className="inp" placeholder={f.placeholder} value={vals[f.name] ?? ""} onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })} />
            </div>
          ))}
          <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "flex-end" }}>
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
    <div className={`q ${dark() ? "dark" : ""}`} style={{ background: "transparent" }}>
      <div role="status" aria-live="polite" style={{ position: "fixed", right: 16, bottom: 16, zIndex: 96, display: "flex", flexDirection: "column", gap: 10, width: "min(380px, calc(100vw - 32px))" }}>
        {toasts.map((t) => (
          <div key={t.id} className="card fade-up" style={{ padding: "14px 16px", background: "var(--card2)", display: "flex", gap: 12, alignItems: "flex-start" }}>
            <span className={`dot ${t.kind === "err" ? "blk" : t.kind === "pending" ? "rev live" : ""}`} style={{ marginTop: 6, flex: "none" }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 500, fontSize: 14 }}>{t.title}</div>
              {t.body ? <div className="mut" style={{ fontSize: 13, lineHeight: 1.45, marginTop: 2 }}>{t.body}</div> : null}
              {t.href ? (
                <a href={t.href} target="_blank" rel="noreferrer" className="mono" style={{ fontSize: 11.5, color: "var(--acc)", display: "inline-block", marginTop: 6 }}>
                  Explorer · tx ↗
                </a>
              ) : null}
            </div>
            <button type="button" className="btn btn-g btn-s btn-i" aria-label="Dismiss" onClick={() => onClose(t.id)} style={{ minHeight: 28, width: 28 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style={{ fill: "none", stroke: "currentColor", strokeWidth: 2 }}><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
