"use client";

import React from "react";
import { CPCB_CATEGORY_STYLES, formatIsoTimeIst } from "@/lib/aqiMeta";
import { POLLUTANT_DISPLAY_META } from "@/lib/indianDefaults";
import type {
  CalculateResponse,
  ExposureVerdict,
  LocationResponse,
} from "@/lib/types";

interface TelemetryVerdictBannerProps {
  coordinates: { latitude: number; longitude: number };
  locationData: LocationResponse | null;
  calculation: CalculateResponse;
  verdict: ExposureVerdict;
}

export function TelemetryVerdictBanner({
  coordinates,
  locationData,
  calculation,
  verdict,
}: TelemetryVerdictBannerProps) {
  const categoryStyle = CPCB_CATEGORY_STYLES[calculation.categoryCode];
  const dominantLabel =
    POLLUTANT_DISPLAY_META[calculation.dominantPollutant].label;

  const containerStyle =
    verdict.level === "GOOD"
      ? "border-emerald-300 bg-emerald-50/80 text-emerald-950"
      : verdict.level === "CAUTION"
        ? "border-amber-300 bg-amber-50/80 text-amber-950"
        : "border-rose-300 bg-rose-50/80 text-rose-950";

  const badgeStyle =
    verdict.level === "GOOD"
      ? "bg-emerald-700 text-white"
      : verdict.level === "CAUTION"
        ? "bg-amber-600 text-white"
        : "bg-rose-700 text-white";

  const place = locationData?.resolvedPlace;
  const placeSummary = place
    ? [place.locality, place.district, place.state, place.country]
        .filter(Boolean)
        .join(", ")
    : `${coordinates.latitude.toFixed(4)}°, ${coordinates.longitude.toFixed(4)}°`;

  const stationText = locationData?.nearestCenter
    ? `Nearest station: ${locationData.nearestCenter.name} (${locationData.nearestCenter.distanceKm} km · ${locationData.nearestCenter.provider})`
    : locationData?.telemetryFallback.message ??
      "Modelled Grid Data (Open-Meteo)";

  return (
    <section className={`rounded-2xl border p-5 shadow-sm ${containerStyle}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider ${badgeStyle}`}
            >
              Verdict: {verdict.level}
            </span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${categoryStyle.badgeClasses}`}
            >
              CPCB {categoryStyle.label}
            </span>
            {place && (
              <span className="rounded-full border border-slate-300/80 bg-white/85 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
                {place.locality} ·{" "}
                <span className="uppercase text-teal-800">{place.areaType}</span>
              </span>
            )}
            <span className="rounded-full border border-slate-300/80 bg-white/85 px-2.5 py-0.5 font-mono text-[11px] text-slate-700">
              {coordinates.latitude.toFixed(4)}°, {coordinates.longitude.toFixed(4)}°
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
            <span className="font-medium">{placeSummary}</span>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-900">
              {stationText}
            </span>
          </div>

          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
            {verdict.headline}
          </h2>
          <p className="text-sm leading-relaxed opacity-90">{verdict.summary}</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-900/10 bg-white/85 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              CPCB NAQI
            </div>
            <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {calculation.aqi}
            </div>
          </div>
          <div className="rounded-xl border border-slate-900/10 bg-white/85 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              Dominant
            </div>
            <div className="font-mono text-xl font-bold text-slate-900">
              {dominantLabel}
            </div>
          </div>
          <div className="rounded-xl border border-slate-900/10 bg-white/85 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              Safest 2h
            </div>
            <div className="font-mono text-xs font-bold text-emerald-800">
              {formatIsoTimeIst(calculation.safestWindow.startTimeIso)}–
              {formatIsoTimeIst(calculation.safestWindow.endTimeIso)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-900/10 bg-white/85 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              Grid Weather
            </div>
            <div className="font-mono text-xs font-semibold text-slate-800">
              {calculation.weather.temperatureC !== null
                ? `${calculation.weather.temperatureC}°C`
                : "—"}
              {calculation.weather.windSpeedKmh !== null
                ? ` · ${calculation.weather.windSpeedKmh} km/h`
                : ""}
              {calculation.weather.surfacePressureHpa !== null
                ? ` · ${calculation.weather.surfacePressureHpa} hPa`
                : ""}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
