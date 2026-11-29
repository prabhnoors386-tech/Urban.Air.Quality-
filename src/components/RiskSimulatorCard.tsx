"use client";

import React from "react";
import { RISK_LEVEL_STYLES } from "@/lib/aqiMeta";
import { DRIVER_LABELS } from "@/lib/indianDefaults";
import { getRiskLevelCode } from "@/lib/riskModel";
import type {
  CalculateResponse,
  SimulatorToggles,
  WhatIfDelta,
} from "@/lib/types";

interface RiskSimulatorCardProps {
  ml: CalculateResponse["ml"];
  toggles: SimulatorToggles;
  simulation: WhatIfDelta;
  safestStartTimeLabel: string;
  onChangeToggles: (next: SimulatorToggles) => void;
  onResetToggles: () => void;
}

export function RiskSimulatorCard({
  ml,
  toggles,
  simulation,
  safestStartTimeLabel,
  onChangeToggles,
  onResetToggles,
}: RiskSimulatorCardProps) {
  const activeScore = simulation.afterScore;
  const activeLevel = getRiskLevelCode(activeScore);
  const style = RISK_LEVEL_STYLES[activeLevel];
  const hasDrop = simulation.deltaPoints > 0;

  const radius = 72;
  const cx = 100;
  const cy = 90;
  const circumference = Math.PI * radius;
  const baseDash =
    (Math.min(100, Math.max(0, ml.exposureScore)) / 100) * circumference;
  const simDash =
    (Math.min(100, Math.max(0, activeScore)) / 100) * circumference;

  return (
    <section className="grid gap-6 lg:grid-cols-12">
      {/* Gauge & Feature Contributions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                VayuRisk-ML Personal Exposure Score
              </h3>
              <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-900">
                Local Model Estimate
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {ml.metrics.modelName} · Ridge λ={ml.metrics.lambda} ·{" "}
              {ml.metrics.totalScenarios} scenarios · R²={ml.metrics.validationR2}
            </p>
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.pillClasses}`}
          >
            {style.label}
          </span>
        </div>

        <div className="mt-4 grid gap-5 md:grid-cols-[200px_1fr] md:items-center">
          <div className="flex flex-col items-center rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <svg
              viewBox="0 0 200 110"
              className="h-32 w-48"
              role="img"
              aria-label={`VayuRisk-ML score ${activeScore} out of 100`}
            >
              <path
                d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth={14}
                strokeLinecap="round"
              />
              {hasDrop && (
                <path
                  d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth={14}
                  strokeLinecap="round"
                  strokeDasharray={`${baseDash} ${circumference}`}
                />
              )}
              <path
                d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
                fill="none"
                stroke={style.strokeHex}
                strokeWidth={14}
                strokeLinecap="round"
                strokeDasharray={`${simDash} ${circumference}`}
              />
              <text
                x={cx}
                y={cy - 14}
                textAnchor="middle"
                className="fill-slate-900 font-mono text-3xl font-bold"
              >
                {activeScore}
              </text>
              <text
                x={cx}
                y={cy + 4}
                textAnchor="middle"
                className="fill-slate-500 text-[11px]"
              >
                out of 100
              </text>
            </svg>

            {hasDrop ? (
              <div className="mt-1 text-center text-xs">
                <span className="font-mono font-semibold text-emerald-700">
                  -{simulation.deltaPoints} pts ({simulation.reductionPct}% drop)
                </span>
                <p className="text-[11px] text-slate-500">
                  from baseline {ml.exposureScore}
                </p>
              </div>
            ) : (
              <p className="mt-1 text-center text-[11px] text-slate-500">
                Baseline Local Model Estimate
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Feature Contributions (vs clean-air reference)
            </div>
            {ml.featureContributions.map((item) => {
              const widthPct = Math.min(100, Math.max(4, Math.abs(item.points) * 2.4));
              const isInc = item.directionCode === "INCREASES";
              const isRed = item.directionCode === "REDUCES";
              return (
                <div
                  key={item.key}
                  className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {DRIVER_LABELS[item.key] ?? item.key}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        isInc
                          ? "text-rose-700"
                          : isRed
                            ? "text-emerald-700"
                            : "text-slate-500"
                      }`}
                    >
                      {item.points > 0 ? `+${item.points}` : item.points} pts
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${
                        isInc
                          ? "bg-rose-500"
                          : isRed
                            ? "bg-emerald-500"
                            : "bg-slate-400"
                      }`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive What-If Simulator */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                What-If Protection Simulator
              </h3>
              <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-900">
                Local Model Estimate
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Toggle swaps to estimate score drops and CO₂ savings.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetToggles}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Clear
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-center">
          <div>
            <div className="text-[11px] font-medium text-teal-800">Simulated</div>
            <div className="font-mono text-xl font-bold text-teal-950 tabular-nums">
              {simulation.afterScore}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-teal-800">Drop</div>
            <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
              -{simulation.deltaPoints}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-teal-800">CO₂ Saved</div>
            <div className="font-mono text-xl font-bold text-teal-900 tabular-nums">
              {simulation.co2SavedGramsPerDay}g
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2 text-xs">
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 hover:bg-slate-50">
            <span className="font-medium text-slate-800">
              Shift outings to safest 2h ({safestStartTimeLabel})
            </span>
            <input
              type="checkbox"
              checked={toggles.shiftToSafestWindow}
              onChange={(e) =>
                onChangeToggles({
                  ...toggles,
                  shiftToSafestWindow: e.target.checked,
                })
              }
              className="h-4 w-4 accent-teal-700"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 hover:bg-slate-50">
            <span className="font-medium text-slate-800">
              Wear fitted N95 / FFP2 mask outdoors
            </span>
            <input
              type="checkbox"
              checked={toggles.wearN95}
              onChange={(e) =>
                onChangeToggles({ ...toggles, wearN95: e.target.checked })
              }
              className="h-4 w-4 accent-teal-700"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 hover:bg-slate-50">
            <span className="font-medium text-slate-800">
              Run indoor HEPA air purifier
            </span>
            <input
              type="checkbox"
              checked={toggles.enableHepa}
              onChange={(e) =>
                onChangeToggles({ ...toggles, enableHepa: e.target.checked })
              }
              className="h-4 w-4 accent-teal-700"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 hover:bg-slate-50">
            <span className="font-medium text-slate-800">
              Wet-mop floors &amp; seal peak-hour drafts
            </span>
            <input
              type="checkbox"
              checked={toggles.enableWetMopSealing}
              onChange={(e) =>
                onChangeToggles({
                  ...toggles,
                  enableWetMopSealing: e.target.checked,
                })
              }
              className="h-4 w-4 accent-teal-700"
            />
          </label>

          <div className="pt-1">
            <div className="mb-1.5 font-semibold text-slate-600">
              Commute Swap:
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: "keep", label: "Keep" },
                  { id: "metro_bus", label: "Metro/Bus" },
                  { id: "carpool", label: "Carpool" },
                  { id: "wfh", label: "WFH" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onChangeToggles({ ...toggles, commuteSwap: opt.id })
                  }
                  className={`rounded-lg border px-2 py-1.5 font-semibold transition ${
                    toggles.commuteSwap === opt.id
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
