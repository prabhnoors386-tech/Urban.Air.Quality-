# VayuSetu — Lightweight Backend-Only Air Quality & ML API Engine

**VayuSetu** is a pure, lightweight backend-only Next.js API engine for location hierarchy lookup, nearest monitoring station discovery, live Open-Meteo telemetry, official rolling-window Indian CPCB NAQI math, and local `VayuRisk-ML` Ridge Regression exposure scoring—with zero frontend bloat and zero required server-side API keys.

---

## 1. Chosen Vertical

**Civic & Environmental Health Backend API / Hyperlocal Exposure Scoring Engine**

Designed as a fast, deterministic JSON backend service returning clean geographic, atmospheric, CPCB NAQI, and personal exposure ML metrics for any client application or optional client-key LLM layer.

---

## 2. Approach and Decision-Making Logic

1. **Zero Frontend Bloat**: All React UI components, Tailwind CSS, PostCSS, browser DOM testing tools, and local prose advisors are removed. `src/app/page.tsx` renders only a minimal plain-HTML endpoint directory.
2. **Parallel Location & Station Lookup (`GET /api/location`)**:
   - Validates `lat` (`-90..90`) and `lon` (`-180..180`) with Zod.
   - Queries OpenStreetMap Nominatim (`zoom=16&addressdetails=1`) and OpenAQ v3 (`radius=25000&limit=3`) in parallel with 8s timeouts and a 10-minute TTL cache.
3. **Pure Numerical Telemetry & ML Brain (`POST /api/calculate`)**:
   - Fetches live Open-Meteo Air Quality (`pm2_5`, `pm10`, `nitrogen_dioxide`, `sulphur_dioxide`, `ozone`, `carbon_monoxide`) and Open-Meteo Weather (`temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `surface_pressure`) in parallel with 8s timeouts and a 10-minute TTL cache.
   - Computes official rolling CPCB NAQI (24h rolling avg for PM2.5/PM10/NO₂/SO₂; 8h rolling avg for O₃/CO in $\text{mg/m}^3$), dynamic safest/peak 2-hour windows, and `VayuRisk-ML` Ridge Regression (`lambda=1.5`, `src/data/risk-model.json` < 2 KB) numeric outputs (`exposureScore`, `riskLevelCode`, `featureContributions`, `whatIfDeltas`, `metrics`).
4. **Optional Client-Key Pass-Through (`POST /api/ai-insights`)**:
   - Returns `200 OK` `{ "enabled": false }` when no `apiKey` is supplied, or forwards pre-calculated JSON numbers to Gemini using the caller's ephemeral `apiKey` without server persistence.

---

## 3. How the Solution Works

- `GET /api/location?lat=<lat>&lon=<lon>` → `{ resolvedPlace: { locality, district, state, country, areaType }, nearestCenter: { name, distanceKm, latitude, longitude, provider } | null }`
- `POST /api/calculate` → `{ aqi, categoryCode, dominantPollutant, pollutants, safestWindow, peakWindow, hourlySeries, weather, ml }`
- `POST /api/ai-insights` → `{ enabled: false }` or `{ enabled: true, model, response, raw }`

---

## 4. Assumptions Made

1. **Keyless Upstream Endpoints**: Open-Meteo and OpenStreetMap Nominatim work without keys. OpenAQ v3 requires an `X-API-Key` header in production; in strictly keyless operation `nearestCenter` cleanly returns `null` unless the caller supplies an optional `x-openaq-api-key` header.
2. **Modelled Grid Telemetry**: Open-Meteo supplies modelled hourly atmospheric grid data (`surface_pressure`, pollutants, and weather) and fails explicitly (`502`) rather than returning fabricated mock values.
3. **Synthetic Training Calibration**: `VayuRisk-ML` is trained on 2,400 synthetic CPCB/WHO-calibrated scenarios (`80/20` split, Ridge $\lambda = 1.5$) for educational risk scoring.

---

## Quick Start

```bash
npm install
npm run train:model
npm test
npm run lint
npm run build
```
