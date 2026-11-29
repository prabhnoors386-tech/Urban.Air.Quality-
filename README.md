# VayuSetu — Zero-Key Hyperlocal Air Quality & VayuRisk-ML Platform

**VayuSetu** is a modular Next.js TypeScript application for real-time hyperlocal air-quality telemetry, rolling CPCB NAQI computation, nearest monitoring station lookup, and local `VayuRisk-ML` exposure scoring—requiring **zero server-side API keys**.

---

## 1. Chosen Vertical

**Civic & Household Environmental Health / Hyperlocal Air Quality Decision Support**

Residents across Indian cities (`Amritsar`, `Delhi`, `Mumbai`, `Kolkata`), university campuses, and villages gain hyperlocal exposure scores, cleanest 2-hour windows, and actionable protective swaps without cloud LLM billing or `.env` API keys.

---

## 2. Approach and Decision-Making Logic

1. **Modular Single-Responsibility Architecture**:
   - **Core Libraries (`src/lib/`)**: `aqi.ts` (CPCB NAQI math), `aqiMeta.ts` (category styles & IST formatters), `indianDefaults.ts` (quick cities `Amritsar`, `Delhi`, `Mumbai`, `Kolkata` & Indian defaults), `riskModel.ts` (`VayuRisk-ML` inference & What-If simulator), `localGuidance.ts` (routine/indoor/checklist engine), `apiHelpers.ts` (rate limiting & JSON validation helpers), `cache.ts` (10-min TTL cache), `rateLimit.ts`, `validation.ts`, `types.ts`.
   - **Services (`src/services/`)**: `http.ts` (shared timeout & OSM helpers), `locationService.ts` (parallel Nominatim reverse-geocoding + OpenAQ v3 25 km lookup with clean `telemetryFallback` status), `geocodeService.ts` (parallel Nominatim + Open-Meteo forward geocoding), `openMeteo.ts` (live 48h history/forecast air & weather with `surface_pressure`), `geminiInsights.ts` (optional client-key Gemini pass-through).
   - **Modular Components (`src/components/`)**: `LocationControls`, `TelemetryVerdictBanner`, `TrendChartCard`, `PollutantBreakdownCard`, `RiskSimulatorCard`, `ActionGuidanceCard`, and `VayuSetuDashboard`.
2. **Official Rolling CPCB NAQI Math**:
   - Computes 24-hour rolling averages for `PM2.5`, `PM10`, `NO₂`, and `SO₂`, and 8-hour rolling averages for `O₃` and `CO` ($\mu\text{g/m}^3 \to \text{mg/m}^3$) prior to CPCB linear interpolation.
3. **Graceful OpenAQ v3 25 km Fallback Status**:
   - `GET /api/location` queries Nominatim and OpenAQ v3 (`radius=25000`) in parallel and cleanly returns `telemetryFallback` (`STATION_FOUND`, `OPENAQ_KEY_NOT_CONFIGURED`, `NO_STATION_WITHIN_25KM`, or `OPENAQ_UNAVAILABLE`) so missing station keys or rural coverage gaps surface cleanly as Open-Meteo modelled grid fallback.

---

## 3. How the Solution Works

- `GET /api/location?lat=<lat>&lon=<lon>` — Resolves locality/district/state/areaType and nearest OpenAQ station (or clean grid fallback status).
- `GET /api/geocode?q=<query>` — Searches villages, campuses, towns, and cities via Nominatim + Open-Meteo.
- `POST /api/calculate` — Fetches live Open-Meteo air & weather, computes rolling CPCB NAQI, 24h windows, and `VayuRisk-ML` outputs.
- `POST /api/ai-insights` — Optional client-key Gemini pass-through (`{ enabled: false }` when omitted; never stores keys on the server).

---

## 4. Assumptions Made

1. Open-Meteo provides modelled grid telemetry (`Modelled Grid Data (Open-Meteo)`), while OpenAQ v3 ground station metadata requires an optional client `x-openaq-api-key` header in production.
2. `VayuRisk-ML` (`Local Model Estimate`) is trained via pure Node.js Ridge Regression ($\lambda = 1.5$) on 2,400 synthetic CPCB/WHO-calibrated scenarios (`src/data/risk-model.json`, `1.19 KB`).
3. Upstream telemetry errors fail cleanly (`502`) with a Retry action rather than substituting fabricated numbers.

---

## Quick Start

```bash
npm install
npm run train:model
npm run lint
npm test
npm run build
npm run dev
```
