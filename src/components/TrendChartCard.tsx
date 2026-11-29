"use client";

import React, { useState } from "react";
import {
  CPCB_CATEGORY_STYLES,
  formatIsoTimeIst,
  formatIsoTimeShort,
} from "@/lib/aqiMeta";
import type { HourlySeriesPoint, TimeWindowSummary } from "@/lib/types";

interface TrendChartCardProps {
  hourlySeries: HourlySeriesPoint[];
  safestWindow: TimeWindowSummary;
  peakWindow: TimeWindowSummary;
}

export function TrendChartCard({
  hourlySeries,
  safestWindow,
  peakWindow,
}: TrendChartCardProps) {
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  if (hourlySeries.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        No 24-hour forecast series available.
      </div>
    );
  }

  const safeIdx = Math.min(selectedIndex, hourlySeries.length - 1);
  const active = hourlySeries[safeIdx];
  const width = 760;
  const height = 240;
  const pad = { top: 24, right: 20, bottom: 36, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxAqi = Math.max(180, ...hourlySeries.map((pt) => pt.aqi), 310);
  const yCeiling = Math.ceil(maxAqi / 50) * 50;

  const xAt = (idx: number) =>
    hourlySeries.length === 1
      ? pad.left + plotW / 2
      : pad.left + (idx / (hourlySeries.length - 1)) * plotW;

  const yAt = (aqi: number) =>
    pad.top +
    plotH -
    (Math.min(yCeiling, Math.max(0, aqi)) / yCeiling) * plotH;

  const polylinePoints = hourlySeries
    .map((pt, idx) => `${xAt(idx).toFixed(1)},${yAt(pt.aqi).toFixed(1)}`)
    .join(" ");

  const areaPath = [
    `M ${xAt(0).toFixed(1)},${(pad.top + plotH).toFixed(1)}`,
    ...hourlySeries.map(
      (pt, idx) => `L ${xAt(idx).toFixed(1)},${yAt(pt.aqi).toFixed(1)}`
    ),
    `L ${xAt(hourlySeries.length - 1).toFixed(1)},${(pad.top + plotH).toFixed(1)}`,
    "Z",
  ].join(" ");

  const renderWindowBand = (
    win: TimeWindowSummary,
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
          width={Math.max(20, x2 - x1)}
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
          className="fill-slate-700 text-[10px] font-semibold"
        >
          {label}
        </text>
      </g>
    );
  };

  const activeStyle = CPCB_CATEGORY_STYLES[active.categoryCode];
  const thresholds = [100, 200, 300].filter((t) => t < yCeiling);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              24-Hour Rolling CPCB NAQI Trend
            </h3>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-900">
              Modelled Grid Data (Open-Meteo)
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Hover or tap any hour to inspect rolling NAQI, particulates, and weather.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-800">
            Safest: {formatIsoTimeIst(safestWindow.startTimeIso)}–
            {formatIsoTimeIst(safestWindow.endTimeIso)}
          </span>
          <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 font-medium text-rose-800">
            Peak: {formatIsoTimeIst(peakWindow.startTimeIso)}–
            {formatIsoTimeIst(peakWindow.endTimeIso)}
          </span>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-56 w-full min-w-[520px]"
          role="img"
          aria-label="24-hour rolling CPCB NAQI trend chart"
        >
          <defs>
            <linearGradient id="vayuNaqiArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f766e" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#0f766e" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {renderWindowBand(
            safestWindow,
            "rgba(16, 185, 129, 0.13)",
            "rgba(5, 150, 105, 0.45)",
            "Safest"
          )}
          {renderWindowBand(
            peakWindow,
            "rgba(244, 63, 94, 0.11)",
            "rgba(225, 29, 72, 0.45)",
            "Peak"
          )}

          {thresholds.map((t) => (
            <g key={t}>
              <line
                x1={pad.left}
                y1={yAt(t)}
                x2={pad.left + plotW}
                y2={yAt(t)}
                stroke="#cbd5e1"
                strokeDasharray="4 4"
              />
              <text
                x={pad.left - 6}
                y={yAt(t) + 3}
                textAnchor="end"
                className="fill-slate-400 font-mono text-[10px]"
              >
                {t}
              </text>
            </g>
          ))}

          <path d={areaPath} fill="url(#vayuNaqiArea)" />
          <polyline
            fill="none"
            stroke="#0f766e"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />

          {hourlySeries.map((pt, idx) => {
            const cx = xAt(idx);
            const cy = yAt(pt.aqi);
            const ptStyle = CPCB_CATEGORY_STYLES[pt.categoryCode];
            const showTick = idx % 3 === 0 || idx === hourlySeries.length - 1;
            return (
              <g key={pt.timeIso}>
                {showTick && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    className="fill-slate-500 font-mono text-[10px]"
                  >
                    {formatIsoTimeShort(pt.timeIso)}
                  </text>
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={idx === safeIdx ? 5.5 : 3.2}
                  fill={idx === safeIdx ? ptStyle.strokeHex : "#ffffff"}
                  stroke={ptStyle.strokeHex}
                  strokeWidth={2}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={12}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => setSelectedIndex(idx)}
                />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-mono font-semibold text-slate-800">
            {formatIsoTimeIst(active.timeIso)}
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${activeStyle.badgeClasses}`}
          >
            NAQI {active.aqi} · {activeStyle.label}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-slate-600 tabular-nums">
          <span>PM2.5 {active.pm2_5 ?? "—"} µg/m³</span>
          <span>PM10 {active.pm10 ?? "—"} µg/m³</span>
          <span>NO₂ {active.nitrogen_dioxide ?? "—"} µg/m³</span>
          {active.temperatureC !== null && <span>{active.temperatureC}°C</span>}
          {active.windSpeedKmh !== null && <span>{active.windSpeedKmh} km/h</span>}
        </div>
      </div>
    </div>
  );
}
