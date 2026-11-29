"use client";
/**
 * Per-agent colours, saved in this browser only (like agent names). Every agent gets one automatically
 * from the palette by session id; the owner can change it on the agent page or when creating a session.
 * Hand-picked so each reads well in light and dark mode.
 */
export const AGENT_PALETTE = [
  { key: "teal", name: "Teal", hex: "#14B8A6" },
  { key: "blue", name: "Blue", hex: "#3B82F6" },
  { key: "violet", name: "Violet", hex: "#8B5CF6" },
  { key: "pink", name: "Pink", hex: "#EC4899" },
  { key: "amber", name: "Amber", hex: "#F59E0B" },
  { key: "red", name: "Red", hex: "#EF4444" },
  { key: "lime", name: "Lime", hex: "#84CC16" },
  { key: "graphite", name: "Graphite", hex: "#94A3B8" },
];
const KEY = "q.colors";
const NEXT = "q.nextColor";

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}") || {};
  } catch {
    return {};
  }
}
function write(m) {
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new CustomEvent("q-colors"));
}

/** Default colour for a session id: 1 teal, 2 blue, 3 violet, … 8 teal again. */
export function defaultColor(id) {
  // Automatic picks rotate through the bright colours only; graphite is there to choose, not to be dealt.
  const n = Math.max(1, parseInt(String(id), 10) || 1);
  return AGENT_PALETTE[(n - 1) % (AGENT_PALETTE.length - 1)].hex;
}
export function colorOf(id) {
  if (id == null || id === "") return AGENT_PALETTE[0].hex;
  return read()[String(id)] || defaultColor(id);
}
export function setAgentColor(id, hex) {
  write({ ...read(), [String(id)]: hex });
}

/** The colour picked on the New session page, applied once the session id is known. */
export function setNextColor(hex) {
  try {
    if (hex) localStorage.setItem(NEXT, hex);
    else localStorage.removeItem(NEXT);
  } catch {
    /* private mode */
  }
}
export function nextColor() {
  try {
    return localStorage.getItem(NEXT) || "";
  } catch {
    return "";
  }
}
export function claimNextColor(id) {
  const hex = nextColor();
  if (hex) {
    setAgentColor(id, hex);
    setNextColor("");
  }
}
