"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActionGuidanceCard } from "@/components/ActionGuidanceCard";
import {
  LocationControls,
  type SelectedCoordinates,
} from "@/components/LocationControls";
import { PollutantBreakdownCard } from "@/components/PollutantBreakdownCard";
import { RiskSimulatorCard } from "@/components/RiskSimulatorCard";
import { TelemetryVerdictBanner } from "@/components/TelemetryVerdictBanner";
import { TrendChartCard } from "@/components/TrendChartCard";
import { formatIsoTimeIst, formatIstTimestamp } from "@/lib/aqiMeta";
import { DEFAULT_CITY, DEFAULT_CONDITIONS } from "@/lib/indianDefaults";
import { buildLocalGuidance } from "@/lib/localGuidance";
import {
  estimatePeakOverlap,
  resolveRiskInputFromConditions,
  simulateIntervention,
} from "@/lib/riskModel";
import type {
  CalculateConditions,
  CalculateResponse,
  LocationResponse,
  SimulatorToggles,
} from "@/lib/types";

const EMPTY_TOGGLES: SimulatorToggles = {
  shiftToSafestWindow: false,
  wearN95: false,
  enableHepa: false,
  enableWetMopSealing: false,
  commuteSwap: "keep",
};

export default function VayuSetuDashboard() {
  const [selectedCoords, setSelectedCoords] = useState<SelectedCoordinates>({
    name: `${DEFAULT_CITY.name}, ${DEFAULT_CITY.state}`,
    latitude: DEFAULT_CITY.latitude,
    longitude: DEFAULT_CITY.longitude,
  });
  const [conditions, setConditions] =
    useState<CalculateConditions>(DEFAULT_CONDITIONS);
  const [locationData, setLocationData] = useState<LocationResponse | null>(null);
  const [calculation, setCalculation] = useState<CalculateResponse | null>(null);
  const [toggles, setToggles] = useState<SimulatorToggles>(EMPTY_TOGGLES);
  const [loading, setLoading] = useState<boolean>(true);
  const [locatingGps, setLocatingGps] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadTelemetry = useCallback(
    async (
      coords: SelectedCoordinates,
      activeConditions: CalculateConditions,
      bypassCache: boolean = false
    ) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const [locRes, calcRes] = await Promise.all([
          fetch(
            `/api/location?lat=${coords.latitude}&lon=${coords.longitude}`
          ),
          fetch("/api/calculate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              latitude: coords.latitude,
              longitude: coords.longitude,
              bypassCache,
              conditions: activeConditions,
            }),
          }),
        ]);

        if (!calcRes.ok) {
          const errJson = (await calcRes.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errJson.error ?? "Failed to fetch live Open-Meteo telemetry."
          );
        }

        const calcPayload = (await calcRes.json()) as CalculateResponse;
        const locPayload = locRes.ok
          ? ((await locRes.json()) as LocationResponse)
          : null;

        setCalculation(calcPayload);
        setLocationData(locPayload);
        setToggles({
          shiftToSafestWindow: calcPayload.aqi > 100,
          wearN95: calcPayload.aqi > 130 && !activeConditions.hasN95,
          enableHepa: calcPayload.aqi > 160 && !activeConditions.hasPurifier,
          enableWetMopSealing: calcPayload.aqi > 90,
          commuteSwap:
            activeConditions.commuteFactor === "solo_car" ||
            activeConditions.commuteFactor === "two_wheeler"
              ? "metro_bus"
              : "keep",
        });
      } catch (err) {
        setCalculation(null);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Unable to load live air quality telemetry."
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadTelemetry(selectedCoords, conditions, false);
    // Initial mount load for default Indian city (Delhi)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectCoords = (
    nextCoords: SelectedCoordinates,
    bypassCache: boolean = false
  ) => {
    setSelectedCoords(nextCoords);
    void loadTelemetry(nextCoords, conditions, bypassCache);
  };

  const handleUseCurrentLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErrorMsg("Geolocation is unavailable in this browser.");
      return;
    }

    setLocatingGps(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const nextCoords: SelectedCoordinates = {
          name: "Current Location",
          latitude: Number(pos.coords.latitude.toFixed(5)),
          longitude: Number(pos.coords.longitude.toFixed(5)),
        };
        setSelectedCoords(nextCoords);
        void loadTelemetry(nextCoords, conditions, true);
      },
      () => {
        setLocatingGps(false);
        setErrorMsg(
          "Location permission was denied. Select Amritsar, Delhi, Mumbai, Kolkata, or search above."
        );
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  };

  const handleUpdateConditions = (next: CalculateConditions) => {
    setConditions(next);
    void loadTelemetry(selectedCoords, next, false);
  };

  const handleResetConditions = () => {
    setConditions(DEFAULT_CONDITIONS);
    void loadTelemetry(selectedCoords, DEFAULT_CONDITIONS, false);
  };

  const simulation = useMemo(() => {
    if (!calculation) return null;
    const peakOverlap = estimatePeakOverlap(
      calculation.aqi,
      calculation.safestWindow,
      calculation.peakWindow,
      calculation.hourlySeries
    );
    const baseInput = resolveRiskInputFromConditions({
      pm25: calculation.pollutants.pm2_5?.rollingAvg ?? 0,
      pm10: calculation.pollutants.pm10?.rollingAvg ?? 0,
      no2: calculation.pollutants.nitrogen_dioxide?.rollingAvg ?? 0,
      peakSmogExposure: peakOverlap,
      conditions,
    });
    return simulateIntervention(baseInput, toggles);
  }, [calculation, conditions, toggles]);

  const guidance = useMemo(() => {
    if (!calculation) return null;
    const fallbackPlace = locationData?.resolvedPlace ?? {
      locality: selectedCoords.name,
      district: null,
      state: null,
      country: "India",
      areaType: "city" as const,
    };
    return buildLocalGuidance(calculation, fallbackPlace, conditions);
  }, [calculation, locationData, selectedCoords.name, conditions]);

  return (
    <div className="min-h-screen bg-canvas pb-14">
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 font-mono text-sm font-bold text-white shadow-sm">
              VS
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  VayuSetu
                </h1>
                <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
                  Zero Required API Keys
                </span>
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                  Modelled Grid Data (Open-Meteo)
                </span>
              </div>
              <p className="text-xs text-slate-500">
                CPCB Rolling NAQI · Nominatim &amp; OpenAQ Station Check · VayuRisk-ML
              </p>
            </div>
          </div>

          {calculation && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono">
                {formatIstTimestamp(calculation.fetchedAtIso)}
              </span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium">
                {calculation.cached ? "10m Cache" : "Fresh Fetch"}
              </span>
              <button
                type="button"
                onClick={() =>
                  void loadTelemetry(selectedCoords, conditions, true)
                }
                disabled={loading}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                {loading ? "Fetching..." : "Refresh"}
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto mt-6 max-w-7xl space-y-6 px-4 sm:px-6">
        <LocationControls
          selectedCoords={selectedCoords}
          conditions={conditions}
          loading={loading}
          locatingGps={locatingGps}
          onSelectCoords={handleSelectCoords}
          onUseCurrentLocation={handleUseCurrentLocation}
          onUpdateConditions={handleUpdateConditions}
          onResetConditions={handleResetConditions}
        />

        {errorMsg && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-5 py-4 text-sm text-rose-900"
          >
            <div>
              <div className="font-semibold">Live Telemetry Unavailable</div>
              <div className="text-xs text-rose-800">{errorMsg}</div>
            </div>
            <button
              type="button"
              onClick={() =>
                void loadTelemetry(selectedCoords, conditions, true)
              }
              className="rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800"
            >
              Retry Live Fetch
            </button>
          </div>
        )}

        {loading && !calculation && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Resolving locality, checking OpenAQ stations, and computing rolling CPCB NAQI...
          </div>
        )}

        {calculation && guidance && simulation && (
          <>
            <TelemetryVerdictBanner
              coordinates={selectedCoords}
              locationData={locationData}
              calculation={calculation}
              verdict={guidance.verdict}
            />

            <section className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <TrendChartCard
                  hourlySeries={calculation.hourlySeries}
                  safestWindow={calculation.safestWindow}
                  peakWindow={calculation.peakWindow}
                />
              </div>
              <div className="lg:col-span-5">
                <PollutantBreakdownCard
                  dominantPollutant={calculation.dominantPollutant}
                  pollutants={calculation.pollutants}
                />
              </div>
            </section>

            <RiskSimulatorCard
              ml={calculation.ml}
              toggles={toggles}
              simulation={simulation}
              safestStartTimeLabel={formatIsoTimeIst(
                calculation.safestWindow.startTimeIso
              )}
              onChangeToggles={setToggles}
              onResetToggles={() => setToggles(EMPTY_TOGGLES)}
            />

            <ActionGuidanceCard guidance={guidance} calculation={calculation} />
          </>
        )}
      </main>
    </div>
  );
}
