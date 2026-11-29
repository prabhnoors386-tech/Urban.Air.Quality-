"use client";

import React, { useMemo, useState } from "react";
import { evaluateWhatIfScenario } from "@/lib/riskModel";
import type {
  CategoryCode,
  HourlyMetricPoint,
  MlCalculationOutput,
  PollutantKey,
  PollutantMetric,
  RiskPredictionInput,
  WindowSummary,
} from "@/lib/types";

const POLLUTANT_ORDER: Array<{
  key: PollutantKey;
  label: string;
}> = [
  { key: "pm2_5", label: "PM2.5" },
  { key: "pm10", label: "PM10" },
  { key: "nitrogen_dioxide", label: "NO₂" },
  { key: "ozone", label: "O₃" },
  { key: "sulphur_dioxide", label: "SO₂" },
  { key: "carbon_monoxide", label: "CO" },
];

const FEATURE_LABELS: Record<string, string> = {
  pm25: "PM2.5 Load",
  pm10: "PM10 Coarse Dust",
  no2: "Traffic NO₂",
  vulnerability: "Vulnerability",
  commuteAndTiming: "Commute & Timing",
  n95Protection: "N95 Respirator",
  indoorSetup: "Indoor Purifier/Seal",
};

function formatShortHour(iso: string): string {
  const m = /T(\d{2}:\d{2})/.exec(iso);
  return m ? m[1] : iso;
}

function getCategoryColor(code: CategoryCode): string {
  switch (code) {
    case "GOOD":
      return "#10b981";
    case "SATISFACTORY":
      return "#84cc16";
    case "MODERATE":
      return "#f59e0b";
    case "POOR":
      return "#f97316";
    case "VERY_POOR":
      return "#ef4444";
    case "SEVERE":
      return "#dc2626";
  }
}

function getSubIndexColor(si: number): string {
  if (si <= 50) return "#10b981";
  if (si <= 100) return "#84cc16";
  if (si <= 200) return "#f59e0b";
  if (si <= 300) return "#f97316";
  return "#ef4444";
}

/* 1. 24-Hour Interactive SVG Forecast Trend Curve */
export function ForecastTrendSvg({
  hourlySeries,
  safestWindow,
  peakWindow,
}: {
  hourlySeries: HourlyMetricPoint[];
  safestWindow: WindowSummary;
  peakWindow: WindowSummary;
}) {
  const [metric, setMetric] = useState<"aqi" | "pm25">("aqi");
  const [selectedIdx, setSelectedIdx] = useState<number>(0);

  if (hourlySeries.length === 0) {
    return (
      <div className="vs-card">
        <p className="vs-section-sub">No 24-hour forecast points available.</p>
      </div>
    );
  }

  const safeIdx = Math.min(selectedIdx, hourlySeries.length - 1);
  const active = hourlySeries[safeIdx];

  const width = 760;
  const height = 250;
  const pad = { top: 24, right: 18, bottom: 38, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const values = hourlySeries.map((pt) =>
    metric === "aqi" ? pt.aqi : (pt.pm2_5 ?? 0)
  );
  const maxVal = Math.max(metric === "aqi" ? 200 : 100, ...values);
  const yMax = Math.ceil(maxVal / 50) * 50;

  const xAt = (idx: number) =>
    hourlySeries.length === 1
      ? pad.left + plotW / 2
      : pad.left + (idx / (hourlySeries.length - 1)) * plotW;

  const yAt = (v: number) =>
    pad.top + plotH - (Math.min(yMax, Math.max(0, v)) / yMax) * plotH;

  const pointsAttr = values
    .map((v, idx) => `${xAt(idx).toFixed(1)},${yAt(v).toFixed(1)}`)
    .join(" ");

  const areaPath = [
    `M ${xAt(0).toFixed(1)},${(pad.top + plotH).toFixed(1)}`,
    ...values.map((v, idx) => `L ${xAt(idx).toFixed(1)},${yAt(v).toFixed(1)}`),
    `L ${xAt(values.length - 1).toFixed(1)},${(pad.top + plotH).toFixed(1)}`,
    "Z",
  ].join(" ");

  const renderWindowShade = (
    win: WindowSummary,
    fill: string,
    stroke: string,
    label: string
  ) => {
    const x1 = Math.max(pad.left, xAt(win.startIndex) - 10);
    const x2 = Math.min(pad.left + plotW, xAt(win.endIndex) + 10);
    return (
      <g>
        <rect
          x={x1}
          y={pad.top}
          width={Math.max(18, x2 - x1)}
          height={plotH}
          fill={fill}
          stroke={stroke}
          strokeDasharray="3 3"
          rx={6}
        />
        <text
          x={(x1 + x2) / 2}
          y={pad.top + 14}
          textAnchor="middle"
          fill="#f8fafc"
          fontSize={10}
          fontWeight={700}
        >
          {label}
        </text>
      </g>
    );
  };

  const gridLines = [0.25, 0.5, 0.75, 1].map((f) => Math.round(yMax * f));

  return (
    <section className="vs-card">
      <div className="vs-between">
        <div>
          <h3 className="vs-section-title">24-Hour Forecast Trend Curve</h3>
          <p className="vs-section-sub">
            Modelled Grid Data (Open-Meteo) · Click any hour dot to inspect exact telemetry.
          </p>
        </div>

        <div className="vs-row">
          <button
            type="button"
            onClick={() => setMetric("aqi")}
            className={`vs-pill ${metric === "aqi" ? "vs-pill-active" : ""}`}
          >
            CPCB AQI
          </button>
          <button
            type="button"
            onClick={() => setMetric("pm25")}
            className={`vs-pill ${metric === "pm25" ? "vs-pill-active" : ""}`}
          >
            PM2.5 (µg/m³)
          </button>
        </div>
      </div>

      <div className="vs-row" style={{ marginTop: 10 }}>
        <span className="vs-badge vs-badge-good">
          Safest Window: {formatShortHour(safestWindow.startTime)}–{formatShortHour(safestWindow.endTime)} IST (avg {safestWindow.avgAqi})
        </span>
        <span className="vs-badge vs-badge-danger">
          Peak Smog: {formatShortHour(peakWindow.startTime)}–{formatShortHour(peakWindow.endTime)} IST (avg {peakWindow.avgAqi})
        </span>
      </div>

      <div style={{ marginTop: 12, overflowX: "auto" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: "100%", minWidth: 540, height: 230, display: "block" }}
          role="img"
          aria-label="24-hour forecast trend SVG chart"
        >
          <defs>
            <linearGradient id="vsCrimsonArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {renderWindowShade(
            safestWindow,
            "rgba(16, 185, 129, 0.14)",
            "rgba(16, 185, 129, 0.5)",
            "Safest"
          )}
          {renderWindowShade(
            peakWindow,
            "rgba(239, 68, 68, 0.16)",
            "rgba(239, 68, 68, 0.55)",
            "Peak"
          )}

          {gridLines.map((val) => {
            const y = yAt(val);
            return (
              <g key={val}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={pad.left + plotW}
                  y2={y}
                  stroke="#2c3844"
                  strokeDasharray="4 4"
                />
                <text
                  x={pad.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#94a3b8"
                  fontSize={10}
                  fontFamily="var(--font-mono)"
                >
                  {val}
                </text>
              </g>
            );
          })}

          <line
            x1={pad.left}
            y1={pad.top + plotH}
            x2={pad.left + plotW}
            y2={pad.top + plotH}
            stroke="#3c4b5b"
          />

          <path d={areaPath} fill="url(#vsCrimsonArea)" />
          <polyline
            fill="none"
            stroke="#ef4444"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={pointsAttr}
          />

          {hourlySeries.map((pt, idx) => {
            const cx = xAt(idx);
            const cy = yAt(values[idx]);
            const isSelected = idx === safeIdx;
            const showTick = idx % 3 === 0 || idx === hourlySeries.length - 1;
            const dotColor =
              metric === "aqi" ? getCategoryColor(pt.categoryCode) : "#ef4444";

            return (
              <g key={pt.time}>
                {showTick && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize={10}
                    fontFamily="var(--font-mono)"
                  >
                    {formatShortHour(pt.time)}
                  </text>
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 6 : 3.4}
                  fill={isSelected ? dotColor : "#182026"}
                  stroke={dotColor}
                  strokeWidth={2.2}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={12}
                  fill="transparent"
                  style={{ cursor: "pointer" }}
                  onClick={() => setSelectedIdx(idx)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                />
              </g>
            );
          })}
        </svg>
      </div>

      <div
        className="vs-card-tight vs-between"
        style={{ marginTop: 10, fontSize: 12 }}
      >
        <div className="vs-row">
          <span className="vs-mono" style={{ fontWeight: 700, color: "#f8fafc" }}>
            {formatShortHour(active.time)} IST
          </span>
          <span className="vs-badge vs-badge-crimson">
            AQI {active.aqi} · {active.categoryCode}
          </span>
        </div>
        <div className="vs-row vs-mono" style={{ color: "#cbd5e1" }}>
          <span>PM2.5 {active.pm2_5?.toFixed(1) ?? "—"}</span>
          <span>PM10 {active.pm10?.toFixed(1) ?? "—"}</span>
          <span>NO₂ {active.nitrogen_dioxide?.toFixed(1) ?? "—"}</span>
          <span>O₃ {active.ozone?.toFixed(1) ?? "—"}</span>
          <span>
            {active.temperatureC !== null ? `${active.temperatureC.toFixed(1)}°C` : "—"}
          </span>
          <span>
            {active.windSpeedKmh !== null ? `${active.windSpeedKmh.toFixed(1)} km/h` : "—"}
          </span>
        </div>
      </div>
    </section>
  );
}

/* 2. Pollutant Sub-Index Animated Horizontal Bar Chart */
export function PollutantSubIndexSvg({
  pollutants,
  dominantPollutant,
}: {
  pollutants: Record<PollutantKey, PollutantMetric | null>;
  dominantPollutant: PollutantKey;
}) {
  return (
    <section className="vs-card">
      <div className="vs-between">
        <div>
          <h3 className="vs-section-title">CPCB Pollutant Sub-Indices</h3>
          <p className="vs-section-sub">
            Rolling 24h (PM2.5, PM10, NO₂, SO₂) &amp; 8h (O₃, CO) NAQI sub-indices (0–500).
          </p>
        </div>
        <span className="vs-badge vs-badge-crimson vs-mono">
          Dominant: {POLLUTANT_ORDER.find((p) => p.key === dominantPollutant)?.label ?? dominantPollutant}
        </span>
      </div>

      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 13 }}>
        {POLLUTANT_ORDER.map(({ key, label }) => {
          const item = pollutants[key];
          if (!item) {
            return (
              <div key={key} style={{ fontSize: 12, color: "#94a3b8" }}>
                {label}: unavailable
              </div>
            );
          }

          const isDom = key === dominantPollutant;
          const pct = Math.min(100, Math.max(3, (item.subIndex / 500) * 100));
          const barColor = getSubIndexColor(item.subIndex);

          return (
            <div key={key}>
              <div
                className="vs-between"
                style={{ fontSize: 12, marginBottom: 5, alignItems: "center" }}
              >
                <div className="vs-row" style={{ gap: 6 }}>
                  <span style={{ fontWeight: 700, color: "#f8fafc" }}>{label}</span>
                  <span
                    className="vs-mono"
                    style={{
                      fontSize: 10,
                      padding: "1px 6px",
                      borderRadius: 4,
                      background: "#0f1419",
                      color: "#94a3b8",
                      border: "1px solid #2c3844",
                    }}
                  >
                    {item.averagingWindowHours}h avg
                  </span>
                  {isDom && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: "1px 6px",
                        borderRadius: 4,
                        background: "#dc2626",
                        color: "#ffffff",
                      }}
                    >
                      PEAK
                    </span>
                  )}
                </div>
                <div className="vs-mono" style={{ color: "#cbd5e1" }}>
                  {item.concentration} {item.unit} ·{" "}
                  <strong style={{ color: "#f8fafc" }}>SI {item.subIndex}</strong>
                </div>
              </div>
              <div className="vs-bar-track">
                <div
                  className="vs-bar-fill"
                  style={{ width: `${pct}%`, backgroundColor: barColor }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* 3. VayuRisk-ML Circular Gauge & Interactive What-If Simulator */
export function VayuRiskGaugeAndSimulator({ ml }: { ml: MlCalculationOutput }) {
  const [toggleN95, setToggleN95] = useState(false);
  const [toggleCommute, setToggleCommute] = useState(false);
  const [toggleSafest, setToggleSafest] = useState(false);
  const [toggleShield, setToggleShield] = useState(false);

  const simulated = useMemo(() => {
    const anyActive =
      toggleN95 || toggleCommute || toggleSafest || toggleShield;
    if (!anyActive || !ml.baseInput) {
      return {
        score: ml.exposureScore,
        dropPoints: 0,
        co2SavedGrams: 0,
      };
    }

    const baseInput: RiskPredictionInput = ml.baseInput;
    const patch: Partial<RiskPredictionInput> = {};
    if (toggleN95) patch.wearsN95 = true;
    if (toggleCommute) patch.commuteMode = "metro_bus";
    if (toggleSafest) {
      patch.peakSmogExposure = Math.min(baseInput.peakSmogExposure, 0.05);
    }
    if (toggleShield) {
      patch.hasHepa = true;
      patch.indoorMitigation = true;
    }

    const res = evaluateWhatIfScenario(baseInput, patch);
    return {
      score: res.exposureScore,
      dropPoints: Math.max(0, Number((ml.exposureScore - res.exposureScore).toFixed(1))),
      co2SavedGrams: res.estimatedCo2SavedGramsPerDay,
    };
  }, [ml, toggleN95, toggleCommute, toggleSafest, toggleShield]);

  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(100, Math.max(0, simulated.score));
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  const gaugeColor =
    progress <= 25
      ? "#10b981"
      : progress <= 50
        ? "#f59e0b"
        : progress <= 75
          ? "#f97316"
          : "#ef4444";

  return (
    <section className="vs-card">
      <div className="vs-between">
        <div>
          <div className="vs-row" style={{ gap: 8 }}>
            <h3 className="vs-section-title">VayuRisk-ML Gauge &amp; What-If Simulator</h3>
            <span className="vs-badge vs-badge-crimson">Local Model Estimate</span>
          </div>
          <p className="vs-section-sub">
            Ridge Regression (λ={ml.metrics.lambda} · {ml.metrics.totalScenarios} scenarios · R²=
            {ml.metrics.validationR2} · MAE={ml.metrics.validationMae})
          </p>
        </div>
        <span className="vs-badge">{ml.riskLevelCode} RISK</span>
      </div>

      <div
        className="vs-grid-2"
        style={{ marginTop: 18, alignItems: "center" }}
      >
        {/* Circular Animated Gauge + Contributions */}
        <div className="vs-col-6" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div
            className="vs-card-tight"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-around",
              gap: 16,
              flexWrap: "wrap",
            }}
          >
            <svg
              width={160}
              height={160}
              viewBox="0 0 160 160"
              role="img"
              aria-label={`VayuRisk-ML score ${simulated.score} out of 100`}
            >
              <circle
                cx={80}
                cy={80}
                r={radius}
                fill="none"
                stroke="#0f1419"
                strokeWidth={14}
              />
              <circle
                cx={80}
                cy={80}
                r={radius}
                fill="none"
                stroke={gaugeColor}
                strokeWidth={14}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                transform="rotate(-90 80 80)"
                style={{ transition: "stroke-dashoffset 0.4s ease, stroke 0.3s ease" }}
              />
              <text
                x={80}
                y={76}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize={30}
                fontWeight={800}
                fontFamily="var(--font-mono)"
              >
                {simulated.score}
              </text>
              <text
                x={80}
                y={98}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize={11}
                fontWeight={600}
              >
                / 100 RISK
              </text>
            </svg>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div>
                <div className="vs-label">Baseline Score</div>
                <div className="vs-mono" style={{ fontSize: 18, fontWeight: 700 }}>
                  {ml.exposureScore}
                </div>
              </div>
              <div>
                <div className="vs-label">Simulated Drop</div>
                <div
                  className="vs-mono"
                  style={{ fontSize: 18, fontWeight: 700, color: "#6ee7b7" }}
                >
                  -{simulated.dropPoints} pts
                </div>
              </div>
              <div>
                <div className="vs-label">CO₂ Saved / Day</div>
                <div
                  className="vs-mono"
                  style={{ fontSize: 16, fontWeight: 700, color: "#cbd5e1" }}
                >
                  {simulated.co2SavedGrams} g
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="vs-label">Numeric Feature Contributions (Δ pts)</div>
            {ml.featureContributions.map((fc) => {
              const widthPct = Math.min(100, Math.max(4, Math.abs(fc.points) * 2.5));
              const isPos = fc.points > 0;
              return (
                <div key={fc.key}>
                  <div
                    className="vs-between"
                    style={{ fontSize: 12, marginBottom: 3 }}
                  >
                    <span style={{ color: "#cbd5e1" }}>
                      {FEATURE_LABELS[fc.key] ?? fc.key}
                    </span>
                    <span
                      className="vs-mono"
                      style={{
                        fontWeight: 700,
                        color: isPos ? "#fca5a5" : fc.points < 0 ? "#6ee7b7" : "#94a3b8",
                      }}
                    >
                      {fc.points > 0 ? `+${fc.points}` : fc.points}
                    </span>
                  </div>
                  <div className="vs-bar-track" style={{ height: 6 }}>
                    <div
                      className="vs-bar-fill"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: isPos
                          ? "#ef4444"
                          : fc.points < 0
                            ? "#10b981"
                            : "#475569",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Interactive What-If Simulator Controls */}
        <div className="vs-col-6" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="vs-between" style={{ alignItems: "center" }}>
            <div className="vs-label" style={{ marginBottom: 0 }}>
              Instant What-If Interventions
            </div>
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              style={{ padding: "4px 10px", fontSize: 11 }}
              onClick={() => {
                setToggleN95(false);
                setToggleCommute(false);
                setToggleSafest(false);
                setToggleShield(false);
              }}
            >
              Reset Toggles
            </button>
          </div>

          <label className="vs-toggle-row">
            <div>
              <div style={{ fontWeight: 600, color: "#f8fafc" }}>
                Wear Fitted N95 Mask
              </div>
              <div className="vs-mono" style={{ fontSize: 11, color: "#94a3b8" }}>
                withN95Score → {ml.whatIfDeltas.withN95Score}
              </div>
            </div>
            <input
              type="checkbox"
              className="vs-checkbox"
              checked={toggleN95}
              onChange={(e) => setToggleN95(e.target.checked)}
            />
          </label>

          <label className="vs-toggle-row">
            <div>
              <div style={{ fontWeight: 600, color: "#f8fafc" }}>
                Clean Commute Swap (Metro / Bus)
              </div>
              <div className="vs-mono" style={{ fontSize: 11, color: "#94a3b8" }}>
                withCleanCommuteScore → {ml.whatIfDeltas.withCleanCommuteScore} · saves{" "}
                {ml.whatIfDeltas.dailyCo2SavedGrams} g CO₂/day
              </div>
            </div>
            <input
              type="checkbox"
              className="vs-checkbox"
              checked={toggleCommute}
              onChange={(e) => setToggleCommute(e.target.checked)}
            />
          </label>

          <label className="vs-toggle-row">
            <div>
              <div style={{ fontWeight: 600, color: "#f8fafc" }}>
                Shift Outings to Safest 2h Window
              </div>
              <div className="vs-mono" style={{ fontSize: 11, color: "#94a3b8" }}>
                withSafestHourScore → {ml.whatIfDeltas.withSafestHourScore}
              </div>
            </div>
            <input
              type="checkbox"
              className="vs-checkbox"
              checked={toggleSafest}
              onChange={(e) => setToggleSafest(e.target.checked)}
            />
          </label>

          <label className="vs-toggle-row">
            <div>
              <div style={{ fontWeight: 600, color: "#f8fafc" }}>
                Indoor Shield (HEPA Purifier + Sealing)
              </div>
              <div className="vs-mono" style={{ fontSize: 11, color: "#94a3b8" }}>
                withIndoorShieldScore → {ml.whatIfDeltas.withIndoorShieldScore}
              </div>
            </div>
            <input
              type="checkbox"
              className="vs-checkbox"
              checked={toggleShield}
              onChange={(e) => setToggleShield(e.target.checked)}
            />
          </label>
        </div>
      </div>
    </section>
  );
}
