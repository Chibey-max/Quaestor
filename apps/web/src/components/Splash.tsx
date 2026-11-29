/** Shown while a client-only page loads: the mark, breathing, on the ambient light. */
export default function Splash() {
  return (
    <div className="q q-splash" aria-busy="true" aria-label="Loading">
      <svg width="44" height="44" viewBox="0 0 30 30" aria-hidden="true">
        <circle cx="15" cy="15" r="11.5" style={{ fill: "none", stroke: "#14B8A6", strokeWidth: 3.4 }} />
        <circle cx="15" cy="15" r="7.8" style={{ fill: "#05070B" }} />
        <rect x="11.3" y="12.4" width="2.4" height="5.2" rx="1.2" style={{ fill: "#14B8A6" }} />
        <rect x="16.3" y="12.4" width="2.4" height="5.2" rx="1.2" style={{ fill: "#14B8A6" }} />
      </svg>
    </div>
  );
}
