"use client";
import React, { useEffect, useRef, useState } from "react";

/**
 * A select drawn by the app instead of the OS: glass popover, keyboard support (arrows, Enter, Esc,
 * type-ahead), and the same onChange({ target: { value } }) shape as a native <select>.
 */
export default function GlassSelect({ id, options, value, defaultValue, onChange, style }) {
  const [inner, setInner] = useState(defaultValue ?? options[0]?.[0] ?? "");
  const cur = value ?? inner;
  const [open, setOpen] = useState(false);
  const [act, setAct] = useState(0);
  const root = useRef(null);
  const label = (options.find((o) => o[0] === cur) || options[0] || ["", ""])[1];

  useEffect(() => {
    if (!open) return;
    setAct(Math.max(0, options.findIndex((o) => o[0] === cur)));
    const off = (e) => root.current && !root.current.contains(e.target) && setOpen(false);
    window.addEventListener("mousedown", off);
    return () => window.removeEventListener("mousedown", off);
  }, [open, cur, options]);

  const pick = (v) => {
    setInner(v);
    setOpen(false);
    onChange && onChange({ target: { value: v }, currentTarget: { value: v } });
  };
  const onKey = (e) => {
    if (e.key === "Escape") return setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      const d = e.key === "ArrowDown" ? 1 : -1;
      setAct((a) => (a + d + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open) pick(options[act][0]);
      else setOpen(true);
    } else if (e.key.length === 1) {
      const i = options.findIndex((o) => o[1].toLowerCase().startsWith(e.key.toLowerCase()));
      if (i >= 0) setAct(i);
    }
  };

  return (
    <div ref={root} className={`gsel ${open ? "open" : ""}`} style={style}>
      <button id={id} type="button" className="inp" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} onKeyDown={onKey}>
        <span>{label}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open ? (
        <ul role="listbox" aria-labelledby={id}>
          {options.map((o, i) => (
            <li key={o[0]} role="option" aria-selected={o[0] === cur} data-active={i === act} onMouseEnter={() => setAct(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o[0])}>
              {o[1]}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
