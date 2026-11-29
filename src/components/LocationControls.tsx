"use client";

import React, { useEffect, useState } from "react";
import {
  COMMUTE_OPTIONS,
  QUICK_INDIAN_CITIES,
  VULNERABILITY_OPTIONS,
} from "@/lib/indianDefaults";
import type {
  CalculateConditions,
  CommuteMode,
  GeocodeSearchResult,
  QuickCityOption,
  VulnerabilityProfile,
} from "@/lib/types";

export interface SelectedCoordinates {
  name: string;
  latitude: number;
  longitude: number;
}

interface LocationControlsProps {
  selectedCoords: SelectedCoordinates;
  conditions: CalculateConditions;
  loading: boolean;
  locatingGps: boolean;
  onSelectCoords: (coords: SelectedCoordinates, bypassCache?: boolean) => void;
  onUseCurrentLocation: () => void;
  onUpdateConditions: (next: CalculateConditions) => void;
  onResetConditions: () => void;
}

export function LocationControls({
  selectedCoords,
  conditions,
  loading,
  locatingGps,
  onSelectCoords,
  onUseCurrentLocation,
  onUpdateConditions,
  onResetConditions,
}: LocationControlsProps) {
  const [query, setQuery] = useState<string>("");
  const [results, setResults] = useState<GeocodeSearchResult[]>([]);
  const [searching, setSearching] = useState<boolean>(false);
  const [showDropdown, setShowDropdown] = useState<boolean>(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [showOptions, setShowOptions] = useState<boolean>(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchNotice(null);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}`);
        if (!res.ok) return;
        const json = (await res.json()) as { results?: GeocodeSearchResult[] };
        const list = json.results ?? [];
        setResults(list);
        setShowDropdown(true);
        if (list.length === 0) {
          setSearchNotice(`No location match found for "${trimmed}".`);
        }
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchNotice("Enter at least 2 characters to search.");
      return;
    }

    setSearching(true);
    setSearchNotice(null);
    setShowDropdown(false);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}`);
      const json = (await res.json()) as {
        results?: GeocodeSearchResult[];
        error?: string;
      };
      if (!res.ok) {
        setSearchNotice(json.error ?? "Geocoding search failed.");
        return;
      }
      const list = json.results ?? [];
      if (list.length === 0) {
        setSearchNotice(
          `No matching village, campus, or city found for "${trimmed}".`
        );
        return;
      }
      const top = list[0];
      setQuery("");
      onSelectCoords({
        name: top.displayLabel,
        latitude: top.latitude,
        longitude: top.longitude,
      });
    } catch {
      setSearchNotice("Unable to reach location search service.");
    } finally {
      setSearching(false);
    }
  };

  const handleQuickCity = (city: QuickCityOption) => {
    setQuery("");
    setSearchNotice(null);
    setShowDropdown(false);
    onSelectCoords({
      name: `${city.name}, ${city.state}`,
      latitude: city.latitude,
      longitude: city.longitude,
    });
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 lg:flex-row lg:items-end"
      >
        <div className="relative flex-1">
          <label
            htmlFor="location-search"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            Search Village, Campus, Town, or City
          </label>
          <div className="relative">
            <input
              id="location-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => {
                if (results.length > 0) setShowDropdown(true);
              }}
              placeholder="Try Mandiala Amritsar, IIT Delhi, GNDU Amritsar, Kolkata..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
            {searching && (
              <span className="absolute right-3 top-3 text-xs text-slate-400">
                Searching...
              </span>
            )}

            {showDropdown && results.length > 0 && (
              <ul className="absolute z-30 mt-1.5 max-h-64 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                {results.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        setShowDropdown(false);
                        setSearchNotice(null);
                        onSelectCoords({
                          name: item.displayLabel,
                          latitude: item.latitude,
                          longitude: item.longitude,
                        });
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-teal-50"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-900">
                          {item.name}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {item.displayLabel} ·{" "}
                          <span className="font-mono">
                            {item.latitude.toFixed(4)}°, {item.longitude.toFixed(4)}°
                          </span>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                        {item.areaType}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={searching || loading || query.trim().length < 2}
            className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50"
          >
            Search
          </button>
          <button
            type="button"
            onClick={onUseCurrentLocation}
            disabled={locatingGps || loading}
            className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            {locatingGps ? "Locating..." : "Use Current Location"}
          </button>
        </div>
      </form>

      {searchNotice && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
          {searchNotice}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-500">
          Quick Indian Cities:
        </span>
        {QUICK_INDIAN_CITIES.map((city) => {
          const active =
            Math.abs(selectedCoords.latitude - city.latitude) < 0.01 &&
            Math.abs(selectedCoords.longitude - city.longitude) < 0.01;
          return (
            <button
              key={city.id}
              type="button"
              onClick={() => handleQuickCity(city)}
              disabled={loading}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                active
                  ? "border-teal-700 bg-teal-700 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-300 hover:bg-teal-50"
              }`}
            >
              {city.name}
            </button>
          );
        })}
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => setShowOptions((prev) => !prev)}
          className="text-xs font-semibold text-teal-800 hover:underline"
        >
          {showOptions
            ? "Hide Personalization Conditions"
            : "+ Optional Household & Commute Conditions (Indian Defaults Active)"}
        </button>

        {showOptions && (
          <div className="mt-3 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-600">
                Sensitivity
              </label>
              <select
                value={String(conditions.vulnerabilityFactor ?? "commuter")}
                onChange={(e) =>
                  onUpdateConditions({
                    ...conditions,
                    vulnerabilityFactor: e.target.value as VulnerabilityProfile,
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                {VULNERABILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-600">
                Commute Mode
              </label>
              <select
                value={String(conditions.commuteFactor ?? "metro_bus")}
                onChange={(e) =>
                  onUpdateConditions({
                    ...conditions,
                    commuteFactor: e.target.value as CommuteMode,
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                {COMMUTE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-600">
                Outdoor Hours
              </label>
              <input
                type="number"
                min={0.5}
                max={12}
                step={0.5}
                value={conditions.outdoorHours ?? 1.5}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0.2) {
                    onUpdateConditions({ ...conditions, outdoorHours: val });
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>

            <div className="flex flex-col justify-center gap-2 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(conditions.hasN95)}
                  onChange={(e) =>
                    onUpdateConditions({ ...conditions, hasN95: e.target.checked })
                  }
                  className="accent-teal-700"
                />
                Wearing N95 outdoors
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(conditions.hasPurifier)}
                  onChange={(e) =>
                    onUpdateConditions({
                      ...conditions,
                      hasPurifier: e.target.checked,
                    })
                  }
                  className="accent-teal-700"
                />
                HEPA purifier indoors
              </label>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={onResetConditions}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset Indian Defaults
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
