"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Phone / small-tablet navigation for the console: a floating glass tab bar with a liquid indicator,
 * and a "More" sheet for everything that doesn't fit five tabs. Hidden above 900px (the sidebar takes over).
 */

// Duotone icons: a soft filled body plus a crisp outline, so the active state can light the body up.
const I: Record<string, ReactNode> = {
  overview: (
    <>
      <path className="f" d="M5 10.6 12 4.5l7 6.1V19a1 1 0 0 1-1 1h-3.5v-5h-5v5H6a1 1 0 0 1-1-1z" />
      <path d="M3.5 11.6 12 4.2l8.5 7.4M5.5 10v9a1 1 0 0 0 1 1h3.5v-5h4v5h3.5a1 1 0 0 0 1-1v-9" />
    </>
  ),
  agents: (
    <>
      <rect className="f" x="4.5" y="7.5" width="15" height="12" rx="4" />
      <path d="M8.5 7.5h7a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4h-7a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4zM12 3.5v4M2.5 12.5v2M21.5 12.5v2" />
      <circle cx="9.5" cy="13.5" r="1.1" className="d" />
      <circle cx="14.5" cy="13.5" r="1.1" className="d" />
    </>
  ),
  approvals: (
    <>
      <path className="f" d="M12 3.5 19.5 6.6V12c0 4.2-3.2 7.6-7.5 8.5-4.3-.9-7.5-4.3-7.5-8.5V6.6z" />
      <path d="M12 3.2 20 6.5V12c0 4.5-3.4 8.3-8 9.2-4.6-.9-8-4.7-8-9.2V6.5zM8.8 12.2l2.2 2.2 4.3-4.6" />
    </>
  ),
  vigil: (
    <>
      <path className="f" d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z" />
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
      <circle cx="12" cy="12" r="1" className="d" />
    </>
  ),
  more: (
    <>
      <rect className="f" x="4" y="4" width="7" height="7" rx="2.2" />
      <rect className="f" x="13" y="13" width="7" height="7" rx="2.2" />
      <rect x="4" y="4" width="7" height="7" rx="2.2" />
      <rect x="13" y="4" width="7" height="7" rx="2.2" />
      <rect x="4" y="13" width="7" height="7" rx="2.2" />
      <rect x="13" y="13" width="7" height="7" rx="2.2" />
    </>
  ),
  holds: (
    <>
      <rect className="f" x="5.5" y="10.5" width="13" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M7.5 10.5h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM12 14.5v2" />
    </>
  ),
  activity: <path d="M3 12.5h3.8l2.7-7 4.5 14 2.7-7H21" />,
  report: (
    <>
      <path className="f" d="M7 3.5h6.5L18 8v11.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" />
      <path d="M13.5 3.5H7a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8zM13.5 3.5V8H18M9.5 12.5h5M9.5 16h5" />
    </>
  ),
  allowlist: <path d="M4 6.5h10M4 12h10M4 17.5h6M14.5 17.2l2.2 2.2 3.8-4.4" />,
  trees: (
    <>
      <rect className="f" x="9" y="3.5" width="6" height="4.5" rx="1.4" />
      <path d="M10.4 3.5h3.2A1.4 1.4 0 0 1 15 4.9v1.7A1.4 1.4 0 0 1 13.6 8h-3.2A1.4 1.4 0 0 1 9 6.6V4.9a1.4 1.4 0 0 1 1.4-1.4zM12 8v3.5M6 11.5h12M6 11.5V15M18 11.5V15M3.5 15h5v5h-5zM15.5 15h5v5h-5z" />
    </>
  ),
  settings: (
    <>
      <circle className="f" cx="12" cy="12" r="3" />
      <path d="M12 2.8l1.6 2.3 2.8-.4.9 2.7 2.6 1.2-.7 2.7 1.6 2.3-2.2 1.7.1 2.8-2.8.4-1.2 2.6-2.7-.8-2.3 1.6-1.7-2.2-2.8.1-.4-2.8-2.6-1.2.8-2.7-1.6-2.3 2.2-1.7-.1-2.8 2.8-.4 1.2-2.6 2.7.8z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  developers: <path d="M8.5 7.5 4 12l4.5 4.5M15.5 7.5 20 12l-4.5 4.5M13.6 4.5l-3.2 15" />,
  docs: (
    <>
      <path className="f" d="M4.5 5.5c2.6-.9 5.1-.6 7.5 1v13c-2.4-1.6-4.9-1.9-7.5-1z" />
      <path d="M12 6.5c-2.4-1.6-4.9-1.9-7.5-1v13c2.6-.9 5.1-.6 7.5 1 2.4-1.6 4.9-1.9 7.5-1v-13c-2.6-.9-5.1-.6-7.5 1zM12 6.5v13" />
    </>
  ),
  site: (
    <>
      <circle className="f" cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5s1.1-6.1 3.4-8.5z" />
    </>
  ),
};

export const Icon = ({ name, size = 22 }: { name: string; size?: number }) => (
  <svg className="q-ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    {I[name]}
  </svg>
);

const TABS: [string, string][] = [
  ["overview", "Home"],
  ["agents", "Agents"],
  ["approvals", "Approvals"],
  ["vigil", "Vigil"],
];
const MORE: [string, string, string?][] = [
  ["holds", "Holds"],
  ["activity", "Activity"],
  ["report", "Latest report"],
  ["allowlist", "Payees"],
  ["trees", "Budget trees"],
  ["settings", "Settings"],
  ["developers", "Developers"],
  ["docs", "Docs", "/docs"],
  ["site", "Website", "/"],
];
const TAB_OF: Record<string, string> = { agent: "agents", newsession: "agents", connect: "overview" };

export default function MobileNav(p: {
  page: string;
  pending: number;
  onGo: (page: string) => void;
}) {
  const [sheet, setSheet] = useState(false);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);
  const tab = TAB_OF[p.page] ?? p.page;
  const active = sheet ? "more" : TABS.some((t) => t[0] === tab) ? tab : "more";
  const idx = ["overview", "agents", "approvals", "vigil", "more"].indexOf(active);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    window.addEventListener("keydown", onKey);
    document.documentElement.classList.add("q-lock");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("q-lock");
    };
  }, [sheet]);

  const go = (page: string, href?: string) => {
    setSheet(false);
    if (href) window.location.href = href;
    else p.onGo(page);
    try {
      navigator.vibrate?.(8);
    } catch {
      /* not supported */
    }
  };

  return (
    <div className="q q-mnav-root" style={{ background: "transparent" }}>
      {sheet ? (
        <div className="q-msheet-scrim" onClick={() => setSheet(false)}>
          <div
            className="q-msheet"
            role="menu"
            aria-label="More"
            onClick={(e) => e.stopPropagation()}
            style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}
            onTouchStart={(e) => (start.current = e.touches[0]!.clientY)}
            onTouchMove={(e) => start.current != null && setDrag(Math.max(0, e.touches[0]!.clientY - start.current))}
            onTouchEnd={() => {
              if (drag > 90) setSheet(false);
              setDrag(0);
              start.current = null;
            }}
          >
            <span className="q-grab" aria-hidden="true" />
            <div className="q-mgrid">
              {MORE.map(([k, t, href], i) => (
                <button key={k} type="button" className={`q-mtile ${tab === k ? "on" : ""}`} style={{ animationDelay: `${0.03 * i}s` }} onClick={() => go(k, href)}>
                  <span className="q-mtile-i">
                    <Icon name={k} size={22} />
                  </span>
                  <span>{t}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <nav className="q-mnav" aria-label="Console">
        <span className="q-mnav-ind" aria-hidden="true" style={{ transform: `translateX(${idx * 100}%)` }} />
        {TABS.map(([k, t]) => (
          <button key={k} type="button" className="q-mtab" aria-current={active === k ? "page" : undefined} onClick={() => go(k)}>
            <span className="q-mtab-i">
              <Icon name={k} />
              {k === "approvals" && p.pending > 0 ? <b className="q-badge">{p.pending > 9 ? "9+" : p.pending}</b> : null}
            </span>
            <span className="q-mtab-t">{t}</span>
          </button>
        ))}
        <button type="button" className="q-mtab" aria-current={active === "more" ? "page" : undefined} aria-expanded={sheet} onClick={() => setSheet((s) => !s)}>
          <span className="q-mtab-i">
            <Icon name="more" />
          </span>
          <span className="q-mtab-t">More</span>
        </button>
      </nav>
    </div>
  );
}
