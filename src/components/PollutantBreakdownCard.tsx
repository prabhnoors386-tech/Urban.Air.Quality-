"use client";

import React from "react";
import { getSubIndexBarClass } from "@/lib/aqiMeta";
import { POLLUTANT_DISPLAY_META } from "@/lib/indianDefaults";
import type { PollutantKey, PollutantMetric } from "@/lib/types";

interface PollutantBreakdownCardProps {
  dominantPollutant: PollutantKey;
  pollutants: Record<PollutantKey, PollutantMetric | null>;
}

const ORDERED_POLLUTANTS: PollutantKey[] = [
  "pm2_5",
  "pm10",
  "nitrogen_dioxide",
  "ozone",
  "carbon_monoxide",
  "sulphur_dioxide",
];

export function PollutantBreakdownCard({
  dominantPollutant,
  pollutants,
}: PollutantBreakdownCardProps) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            CPCB Pollutant Sub-Indices
          </h3>
          <p className="text-xs text-slate-500">
            Rolling 24h (PM2.5/PM10/NO₂/SO₂) &amp; 8h (O₃/CO) averages.
          </p>
        </div>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold text-slate-700">
          Dominant: {POLLUTANT_DISPLAY_META[dominantPollutant].label}
        </span>
      </div>

      <div className="mt-4 space-y-3">
        {ORDERED_POLLUTANTS.map((key) => {
          const metric = pollutants[key];
          if (!metric) return null;

          const meta = POLLUTANT_DISPLAY_META[key];
          const isDominant = key === dominantPollutant;
          const pct = Math.min(100, Math.max(3, (metric.subIndex / 500) * 100));

          return (
            <div key={key} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-800">{meta.label}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                    {metric.averagingHours}h avg
                  </span>
                  {isDominant && (
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
                      Peak
                    </span>
                  )}
                </div>
                <div className="font-mono text-slate-600 tabular-nums">
                  {metric.rollingAvg} {meta.unit}
                  {metric.instantaneous !== null && (
                    <span className="text-slate-400"> (hr {metric.instantaneous})</span>
                  )}{" "}
                  · <span className="font-semibold text-slate-900">SI {metric.subIndex}</span>
                </div>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${getSubIndexBarClass(metric.subIndex)}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
