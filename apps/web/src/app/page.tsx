/** Placeholder until the UI designs land. All logic lives in /api, /shop and src/lib. */
export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui", padding: 24, maxWidth: 640 }}>
      <h1>Quaestor</h1>
      <p>Agents earn their spending limits and can&apos;t pay a contract that hasn&apos;t been checked.</p>
      <ul>
        <li><a href="/api/config">/api/config</a></li>
        <li><a href="/api/stats">/api/stats</a></li>
        <li><a href="/api/health">/api/health</a></li>
        <li><a href="/api/activity">/api/activity</a></li>
      </ul>
    </main>
  );
}
