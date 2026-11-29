"use client";

import React, { useState } from "react";
import type {
  AiInsightsResponse,
  CalculateResponse,
  LocalGuidancePlan,
} from "@/lib/types";

interface ActionGuidanceCardProps {
  guidance: LocalGuidancePlan;
  calculation: CalculateResponse;
}

export function ActionGuidanceCard({
  guidance,
  calculation,
}: ActionGuidanceCardProps) {
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [clientApiKey, setClientApiKey] = useState<string>("");
  const [aiResponse, setAiResponse] = useState<AiInsightsResponse | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);

  const completedCount = guidance.checklist.filter(
    (item) => checkedIds[item.id]
  ).length;

  const handleRequestAiInsights = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setAiResponse(null);
    try {
      const res = await fetch("/api/ai-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          calculatedData: {
            aqi: calculation.aqi,
            categoryCode: calculation.categoryCode,
            dominantPollutant: calculation.dominantPollutant,
            weather: calculation.weather,
            safestWindow: calculation.safestWindow,
            peakWindow: calculation.peakWindow,
            exposureScore: calculation.ml.exposureScore,
            riskLevelCode: calculation.ml.riskLevelCode,
          },
          apiKey: clientApiKey.trim() || undefined,
        }),
      });
      const data = (await res.json()) as AiInsightsResponse;
      setAiResponse(data);
    } catch {
      setAiResponse({
        enabled: true,
        error: "Unable to reach /api/ai-insights.",
      });
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <section className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-7">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-base font-semibold text-slate-900">
            Tailored Daily Exposure Routine
          </h3>
          <p className="text-xs text-slate-500">
            Deterministic guidance derived directly from rolling CPCB NAQI and weather windows.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {guidance.routines.map((block) => (
              <div
                key={block.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase text-teal-800">
                  <span>{block.period}</span>
                  <span className="font-mono text-slate-600">
                    {block.windowLabel}
                  </span>
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {block.title}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {block.detail}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-base font-semibold text-slate-900">
            Indoor Air Protection Steps
          </h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {guidance.indoorSteps.map((step) => (
              <div
                key={step.id}
                className="rounded-xl border border-slate-100 bg-slate-50 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">
                    {step.title}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      step.priority === "essential"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {step.priority}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {step.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-6 lg:col-span-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              Action Checklist
            </h3>
            <span className="font-mono text-xs font-semibold text-teal-800">
              {completedCount}/{guidance.checklist.length} done
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {guidance.checklist.map((item) => {
              const checked = Boolean(checkedIds[item.id]);
              return (
                <label
                  key={item.id}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                    checked
                      ? "border-emerald-200 bg-emerald-50/60"
                      : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setCheckedIds((prev) => ({
                        ...prev,
                        [item.id]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <div>
                    <div
                      className={`text-xs font-semibold ${
                        checked
                          ? "text-emerald-900 line-through"
                          : "text-slate-900"
                      }`}
                    >
                      {item.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {item.detail}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* Optional Client-Key AI Pass-Through */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-base font-semibold text-slate-900">
            Optional Client-Key Gemini Insights
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Zero server keys required. Leave blank to stay 100% local, or enter your own ephemeral Gemini API key.
          </p>
          <form onSubmit={handleRequestAiInsights} className="mt-3 flex gap-2">
            <input
              type="password"
              value={clientApiKey}
              onChange={(e) => setClientApiKey(e.target.value)}
              placeholder="Optional client Gemini API key..."
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={aiLoading}
              className="rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {aiLoading ? "Sending..." : "Generate"}
            </button>
          </form>

          {aiResponse && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              {!aiResponse.enabled && (
                <span>
                  Local-only mode active (no API key provided; returned{" "}
                  <code>{`{"enabled":false}`}</code>).
                </span>
              )}
              {aiResponse.enabled && aiResponse.error && (
                <span className="text-rose-700">{aiResponse.error}</span>
              )}
              {aiResponse.enabled && aiResponse.response && (
                <p className="whitespace-pre-line leading-relaxed">
                  {aiResponse.response}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
