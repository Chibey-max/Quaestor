"use client";
/**
 * One theme for the whole document. The class lives on <html>, so a switch is a single class flip
 * (no React re-render on the critical path). Components learn about it afterwards to update things
 * like the 3D bot's lighting.
 */
export function readTheme() {
  try {
    return JSON.parse(localStorage.getItem("q.theme") || '"light"') === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(t) {
  const d = document.documentElement;
  d.classList.toggle("dark", t === "dark");
  d.classList.toggle("dark-bg", t === "dark");
  d.style.colorScheme = t;
}

/** Switch theme at once: one class flip, colour transitions paused for that frame so nothing lags. */
export function flipTheme(next, commit) {
  try {
    localStorage.setItem("q.theme", JSON.stringify(next));
  } catch {
    /* private mode */
  }
  const root = document.documentElement;
  root.classList.add("q-swap");
  applyTheme(next);
  // Paint first; React (and the 3D bot's lighting) catch up right after, off the click's critical path.
  requestAnimationFrame(() =>
    setTimeout(() => {
      root.classList.remove("q-swap");
      commit && commit(next);
      window.dispatchEvent(new CustomEvent("q-theme", { detail: next }));
    }, 0),
  );
}
