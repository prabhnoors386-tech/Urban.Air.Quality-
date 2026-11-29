export default function StatusPage() {
  return (
    <main>
      <h1>VayuSetu Backend API Engine</h1>
      <p>Status: operational (backend-only Next.js API mode, zero server-side API keys required).</p>
      <h2>Available Endpoints</h2>
      <ul>
        <li>
          <code>GET /api/location?lat=&lt;lat&gt;&amp;lon=&lt;lon&gt;</code> — Reverse-geocodes place
          hierarchy via OpenStreetMap Nominatim and queries nearest monitoring center via OpenAQ v3.
        </li>
        <li>
          <code>POST /api/calculate</code> — Fetches live Open-Meteo air quality and weather,
          computes rolling CPCB NAQI and <code>VayuRisk-ML</code> numeric outputs.
        </li>
        <li>
          <code>POST /api/ai-insights</code> — Optional client-key Gemini pass-through for
          pre-calculated JSON numbers (returns <code>{`{"enabled":false}`}</code> when omitted).
        </li>
      </ul>
    </main>
  );
}
