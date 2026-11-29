# VayuSetu — Hyperlocal Air Quality & VayuRisk-ML Dashboard

**VayuSetu** is a lightweight, zero-required-API-key Next.js application pairing a pure backend API engine (`GET /api/location`, `POST /api/calculate`, `POST /api/ai-insights`) with a high-contrast dark-slate and crimson-red interactive SVG dashboard.

---

## 1. Chosen Vertical

**Civic & Household Environmental Health (Hyperlocal Air Quality & Exposure Decision Support)**

Delivers real-time atmospheric telemetry, official Indian CPCB NAQI sub-index tracking, and local personal exposure risk modeling across villages, university campuses, towns, and cities without requiring server-side API keys or heavy charting dependencies.

---

## 2. Approach and Decision-Making Logic

1. **Zero Heavy UI/Chart Dependencies**: Pure CSS (`src/app/globals.css`) and native React + SVG charts (`src/components/VayuCharts.tsx`) keep the repository footprint compact (`< 1 MB` excluding `node_modules` and `.next`) while enforcing WCAG AA contrast (`#0f1419` canvas, `#182026` cards, `#f8fafc`/`#cbd5e1` text, `#dc2626` crimson actions, and SVG-icon-paired semantic badges).
2. **Real Hyperlocal Location & Monitoring Lookup (`GET /api/location`)**: Queries OpenStreetMap Nominatim (`zoom=16&addressdetails=1`) and OpenAQ v3 (`radius=25000&limit=3`) in parallel (`8s` timeout, `10-min` TTL cache), surfacing exact resolved place details (`locality`, `district`, `state`, `country`, `areaType`) and nearest OpenAQ station distance when available (`null` when unauthenticated/unavailable—never mocked).
3. **Pure Numerical Telemetry & ML Brain (`POST /api/calculate`)**:
   - Fetches live Open-Meteo Air Quality (`pm2_5`, `pm10`, `nitrogen_dioxide`, `sulphur_dioxide`, `ozone`, `carbon_monoxide`) and Weather (`temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `surface_pressure`) in parallel (`8s` timeout, `10-min` TTL cache).
   - Computes official rolling-window CPCB NAQI (`24h` for `PM2.5`, `PM10`, `NO₂`, `SO₂`; `8h` for `O₃`, `CO`) and evaluates `VayuRisk-ML` (`src/data/risk-model.json`, `1,221` bytes, 2,400 CPCB/WHO scenarios, 80/20 split, Ridge Regression $\lambda=1.5$, Validation $R^2=0.9879$, $\text{MAE}=1.499$).
4. **Client-Side Persistence & Optional AI Pass-Through**:
   - Saved places, named routine profiles, latest telemetry snapshot, and optional Gemini API keys stay strictly inside browser `localStorage`.
   - `POST /api/ai-insights` returns `{ enabled: false }` if no client key is provided, or forwards calculated numbers directly to Gemini without storing keys on the server.

---

## 3. How the Solution Works

- **Location Bar**: Supports browser GPS (`Use My Current Location`), custom place lookup/saving (`localStorage`), and 4 quick cities (`Amritsar`, `Delhi`, `Mumbai`, `Kolkata`).
- **Saved Profiles & Modes**: 3 non-compulsory mode pills (`I'm at Home`, `Heading Outside`, `Custom (All Options)`) and optional conditions (`whoFor`, `outdoorHours`, `travelMode`, `hasN95`, `hasPurifier`) trigger immediate recalculation via `POST /api/calculate`.
- **Interactive SVG Visualizations**:
  1. **24-Hour Forecast Trend Curve** with `aqi`/`pm25` toggle, highlighted Safest/Peak windows, and clickable hourly dots.
  2. **Pollutant Sub-Index Bar Chart** across all 6 CPCB pollutants.
  3. **VayuRisk-ML Circular Gauge & What-If Simulator** with live toggles (`withN95Score`, `withCleanCommuteScore`, `withSafestHourScore`, `withIndoorShieldScore`) and `dailyCo2SavedGrams`.

---

## 4. Assumptions Made

1. Ambient pollutants and weather use `Modelled Grid Data (Open-Meteo)` when nearby ground monitoring stations are absent or require OpenAQ v3 keys.
2. `VayuRisk-ML` scores and What-If reductions are `Local Model Estimate` values calibrated to synthetic CPCB/WHO exposure curves, not clinical diagnoses.
3. Commute $\text{CO}_2$ savings compare representative 16 km daily round-trip factors (`solo_car`, `carpool`, `two_wheeler`, `metro_bus`, `wfh`).

---

## Quick Start

```bash
npm install
npm run train:model
npm test
npm run lint
npm run build
npm run dev
```

Open `http://localhost:3000`.
