"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  IconAlertTriangle,
  IconDroplet,
  IconKey,
  IconMapPin,
  IconOctagonAlert,
  IconRadio,
  IconRefresh,
  IconShieldCheck,
  IconThermometer,
  IconWind,
} from "@/components/Icons";
import {
  ForecastTrendSvg,
  PollutantSubIndexSvg,
  VayuRiskGaugeAndSimulator,
} from "@/components/VayuCharts";
import type {
  AiInsightsApiResponse,
  CalculateApiResponse,
  CommuteMode,
  LocationApiResponse,
  PollutantKey,
  VulnerabilityProfile,
} from "@/lib/types";

type ModePill = "home" | "outside" | "custom";

interface SavedPlace {
  id: string;
  customName: string;
  latitude: number;
  longitude: number;
  areaType?: string;
}

interface ConditionState {
  modePill: ModePill;
  whoFor: VulnerabilityProfile | "";
  outdoorHours: string;
  travelMode: CommuteMode | "";
  hasN95: boolean;
  hasPurifier: boolean;
}

interface SavedProfile extends ConditionState {
  id: string;
  name: string;
}

const STORAGE_PLACES = "vayusetu_saved_places_v1";
const STORAGE_PROFILES = "vayusetu_saved_profiles_v1";
const STORAGE_CACHE = "vayusetu_last_snapshot_v1";
const STORAGE_GEMINI_KEY = "vayusetu_gemini_api_key";
const STORAGE_GEMINI_MODEL = "vayusetu_gemini_model";

const QUICK_CITIES: Array<{ name: string; lat: number; lon: number }> = [
  { name: "Amritsar", lat: 31.634, lon: 74.8723 },
  { name: "Delhi", lat: 28.6139, lon: 77.209 },
  { name: "Mumbai", lat: 19.076, lon: 72.8777 },
  { name: "Kolkata", lat: 22.5726, lon: 88.3639 },
];

const DEFAULT_SAVED_PROFILES: SavedProfile[] = [
  {
    id: "prof-campus",
    name: "My Campus Routine",
    modePill: "outside",
    whoFor: "athlete_student",
    outdoorHours: "2.5",
    travelMode: "metro_bus",
    hasN95: false,
    hasPurifier: false,
  },
  {
    id: "prof-village",
    name: "Village Home",
    modePill: "home",
    whoFor: "senior_respiratory",
    outdoorHours: "1.0",
    travelMode: "wfh",
    hasN95: false,
    hasPurifier: false,
  },
];

const POLLUTANT_DISPLAY: Record<PollutantKey, string> = {
  pm2_5: "PM2.5",
  pm10: "PM10",
  nitrogen_dioxide: "NO₂",
  sulphur_dioxide: "SO₂",
  ozone: "O₃",
  carbon_monoxide: "CO",
};

function deriveHeroVerdict(
  calc: CalculateApiResponse
): {
  label: "GOOD" | "CAUTION" | "NOT GOOD";
  badgeClass: string;
  detail: string;
} {
  const { categoryCode, ml } = calc;
  if (
    categoryCode === "POOR" ||
    categoryCode === "VERY_POOR" ||
    categoryCode === "SEVERE" ||
    ml.riskLevelCode === "HIGH" ||
    ml.riskLevelCode === "CRITICAL"
  ) {
    return {
      label: "NOT GOOD",
      badgeClass: "vs-badge-danger",
      detail: `CPCB ${categoryCode} (${calc.aqi}) and ${ml.riskLevelCode} personal exposure (${ml.exposureScore}/100).`,
    };
  }
  if (categoryCode === "MODERATE" || ml.riskLevelCode === "ELEVATED") {
    return {
      label: "CAUTION",
      badgeClass: "vs-badge-caution",
      detail: `CPCB ${categoryCode} (${calc.aqi}) with ${ml.riskLevelCode} exposure (${ml.exposureScore}/100).`,
    };
  }
  return {
    label: "GOOD",
    badgeClass: "vs-badge-good",
    detail: `CPCB ${categoryCode} (${calc.aqi}) and ${ml.riskLevelCode} exposure (${ml.exposureScore}/100).`,
  };
}

function buildConditionsPayload(cond: ConditionState) {
  const out: Record<string, unknown> = {};
  if (cond.modePill === "home") out.mode = "indoor";
  else if (cond.modePill === "outside") out.mode = "outdoor";

  if (cond.whoFor) out.vulnerabilityFactor = cond.whoFor;
  if (cond.travelMode) out.commuteFactor = cond.travelMode;
  const hrs = Number(cond.outdoorHours);
  if (cond.outdoorHours.trim() && Number.isFinite(hrs) && hrs >= 0.2) {
    out.outdoorHours = Math.min(12, hrs);
  }
  if (cond.hasN95) out.hasN95 = true;
  if (cond.hasPurifier) out.hasPurifier = true;
  return out;
}

export default function VayuDashboard() {
  const [coords, setCoords] = useState<{ lat: number; lon: number }>({
    lat: 28.6139,
    lon: 77.209,
  });
  const [customPlaceInput, setCustomPlaceInput] = useState<string>("Delhi");
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [savedProfiles, setSavedProfiles] = useState<SavedProfile[]>(
    DEFAULT_SAVED_PROFILES
  );
  const [activeProfileId, setActiveProfileId] = useState<string>("");
  const [newProfileName, setNewProfileName] = useState<string>("");

  const [conditions, setConditions] = useState<ConditionState>({
    modePill: "custom",
    whoFor: "",
    outdoorHours: "",
    travelMode: "",
    hasN95: false,
    hasPurifier: false,
  });

  const [locationData, setLocationData] = useState<LocationApiResponse | null>(
    null
  );
  const [calcData, setCalcData] = useState<CalculateApiResponse | null>(null);
  const [lastUpdatedIst, setLastUpdatedIst] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [locatingGps, setLocatingGps] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Optional Client-Side AI Connect Drawer
  const [showAiDrawer, setShowAiDrawer] = useState<boolean>(false);
  const [geminiKey, setGeminiKey] = useState<string>("");
  const [geminiModel, setGeminiModel] = useState<string>("gemini-2.5-flash");
  const [aiInsights, setAiInsights] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const persistSnapshot = useCallback(
    (
      nextCoords: { lat: number; lon: number },
      placeName: string,
      locRes: LocationApiResponse | null,
      calcRes: CalculateApiResponse | null,
      ts: string
    ) => {
      try {
        window.localStorage.setItem(
          STORAGE_CACHE,
          JSON.stringify({
            coords: nextCoords,
            placeName,
            locationData: locRes,
            calcData: calcRes,
            lastUpdatedIst: ts,
          })
        );
      } catch {
        // Ignore storage quota errors
      }
    },
    []
  );

  const fetchCalculateOnly = useCallback(
    async (
      targetCoords: { lat: number; lon: number },
      cond: ConditionState,
      existingLoc: LocationApiResponse | null,
      placeLabel: string
    ) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch("/api/calculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            latitude: targetCoords.lat,
            longitude: targetCoords.lon,
            conditions: buildConditionsPayload(cond),
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || "Calculation API failed.");
        }
        const typed = json as CalculateApiResponse;
        const ts = new Date().toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour12: false,
        }) + " IST";
        setCalcData(typed);
        setLastUpdatedIst(ts);
        persistSnapshot(targetCoords, placeLabel, existingLoc, typed, ts);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to compute live telemetry."
        );
      } finally {
        setLoading(false);
      }
    },
    [persistSnapshot]
  );

  const fetchLocationAndCalculate = useCallback(
    async (
      targetCoords: { lat: number; lon: number },
      cond: ConditionState,
      preferredLabel?: string
    ) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const [locRes, calcRes] = await Promise.all([
          fetch(
            `/api/location?lat=${targetCoords.lat}&lon=${targetCoords.lon}`
          ),
          fetch("/api/calculate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              latitude: targetCoords.lat,
              longitude: targetCoords.lon,
              conditions: buildConditionsPayload(cond),
            }),
          }),
        ]);

        const locJson = locRes.ok
          ? ((await locRes.json()) as LocationApiResponse)
          : null;
        const calcJson = await calcRes.json();
        if (!calcRes.ok) {
          throw new Error(calcJson?.error || "Live telemetry API failed.");
        }

        const typedCalc = calcJson as CalculateApiResponse;
        const label =
          preferredLabel ||
          locJson?.resolvedPlace.locality ||
          `${targetCoords.lat.toFixed(3)}, ${targetCoords.lon.toFixed(3)}`;
        const ts =
          new Date().toLocaleTimeString("en-IN", {
            timeZone: "Asia/Kolkata",
            hour12: false,
          }) + " IST";

        setCoords(targetCoords);
        setLocationData(locJson);
        setCalcData(typedCalc);
        setCustomPlaceInput(label);
        setLastUpdatedIst(ts);
        setAiInsights(null);
        persistSnapshot(targetCoords, label, locJson, typedCalc, ts);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Unable to load live location or telemetry."
        );
      } finally {
        setLoading(false);
      }
    },
    [persistSnapshot]
  );

  // Hydrate browser localStorage & run initial live sync
  useEffect(() => {
    let initialCoords = { lat: 28.6139, lon: 77.209 };
    let initialLabel = "Delhi";

    try {
      const rawPlaces = window.localStorage.getItem(STORAGE_PLACES);
      if (rawPlaces) setSavedPlaces(JSON.parse(rawPlaces) as SavedPlace[]);

      const rawProfiles = window.localStorage.getItem(STORAGE_PROFILES);
      if (rawProfiles) {
        const parsed = JSON.parse(rawProfiles) as SavedProfile[];
        if (parsed.length > 0) setSavedProfiles(parsed);
      }

      const rawKey = window.localStorage.getItem(STORAGE_GEMINI_KEY);
      if (rawKey) setGeminiKey(rawKey);
      const rawModel = window.localStorage.getItem(STORAGE_GEMINI_MODEL);
      if (rawModel) setGeminiModel(rawModel);

      const rawCache = window.localStorage.getItem(STORAGE_CACHE);
      if (rawCache) {
        const snap = JSON.parse(rawCache);
        if (snap.coords?.lat !== undefined && snap.coords?.lon !== undefined) {
          initialCoords = snap.coords;
          setCoords(snap.coords);
        }
        if (snap.placeName) {
          initialLabel = snap.placeName;
          setCustomPlaceInput(snap.placeName);
        }
        if (snap.locationData) setLocationData(snap.locationData);
        if (snap.calcData) setCalcData(snap.calcData);
        if (snap.lastUpdatedIst) setLastUpdatedIst(snap.lastUpdatedIst);
      }
    } catch {
      // Ignore malformed storage entries
    }

    void fetchLocationAndCalculate(
      initialCoords,
      {
        modePill: "custom",
        whoFor: "",
        outdoorHours: "",
        travelMode: "",
        hasN95: false,
        hasPurifier: false,
      },
      initialLabel
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateConditionAndRecalculate = (patch: Partial<ConditionState>) => {
    const next = { ...conditions, ...patch };
    setConditions(next);
    setActiveProfileId("");
    void fetchCalculateOnly(coords, next, locationData, customPlaceInput);
  };

  const handleApplySavedProfile = (prof: SavedProfile) => {
    const nextCond: ConditionState = {
      modePill: prof.modePill,
      whoFor: prof.whoFor,
      outdoorHours: prof.outdoorHours,
      travelMode: prof.travelMode,
      hasN95: prof.hasN95,
      hasPurifier: prof.hasPurifier,
    };
    setActiveProfileId(prof.id);
    setConditions(nextCond);
    void fetchCalculateOnly(coords, nextCond, locationData, customPlaceInput);
  };

  const handleSaveNewProfile = () => {
    const name = newProfileName.trim();
    if (!name) return;
    const created: SavedProfile = {
      ...conditions,
      id: `prof-${Date.now()}`,
      name,
    };
    const nextList = [created, ...savedProfiles].slice(0, 8);
    setSavedProfiles(nextList);
    setActiveProfileId(created.id);
    setNewProfileName("");
    try {
      window.localStorage.setItem(STORAGE_PROFILES, JSON.stringify(nextList));
    } catch {
      // Ignore storage error
    }
  };

  const handleFindPlaceByName = async () => {
    const q = customPlaceInput.trim();
    if (q.length < 2) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/location?q=${encodeURIComponent(q)}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `No location found for "${q}".`);
      }
      const nextCoords = {
        lat: json.coordinates.latitude as number,
        lon: json.coordinates.longitude as number,
      };
      const locPayload: LocationApiResponse = {
        resolvedPlace: json.resolvedPlace,
        nearestCenter: json.nearestCenter,
      };
      setCoords(nextCoords);
      setLocationData(locPayload);
      setCustomPlaceInput(json.resolvedPlace.locality);
      await fetchCalculateOnly(
        nextCoords,
        conditions,
        locPayload,
        json.resolvedPlace.locality
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Place lookup failed."
      );
      setLoading(false);
    }
  };

  const handleSaveCurrentPlace = () => {
    const label = customPlaceInput.trim() || locationData?.resolvedPlace.locality;
    if (!label) return;
    const item: SavedPlace = {
      id: `place-${Date.now()}`,
      customName: label,
      latitude: coords.lat,
      longitude: coords.lon,
      areaType: locationData?.resolvedPlace.areaType,
    };
    const deduped = savedPlaces.filter(
      (p) => p.customName.toLowerCase() !== label.toLowerCase()
    );
    const nextList = [item, ...deduped].slice(0, 8);
    setSavedPlaces(nextList);
    try {
      window.localStorage.setItem(STORAGE_PLACES, JSON.stringify(nextList));
    } catch {
      // Ignore
    }
  };

  const handleRemoveSavedPlace = (id: string) => {
    const nextList = savedPlaces.filter((p) => p.id !== id);
    setSavedPlaces(nextList);
    try {
      window.localStorage.setItem(STORAGE_PLACES, JSON.stringify(nextList));
    } catch {
      // Ignore
    }
  };

  const handleUseCurrentLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErrorMsg("Geolocation unavailable in this browser.");
      return;
    }
    setLocatingGps(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await fetchLocationAndCalculate(
            {
              lat: Number(pos.coords.latitude.toFixed(5)),
              lon: Number(pos.coords.longitude.toFixed(5)),
            },
            conditions
          );
        } finally {
          setLocatingGps(false);
        }
      },
      () => {
        setLocatingGps(false);
        setErrorMsg("Location access denied or timed out.");
      },
      { enableHighAccuracy: false, timeout: 9000 }
    );
  };

  const handleGenerateAiInsights = async () => {
    if (!calcData) return;
    const trimmedKey = geminiKey.trim();
    try {
      if (trimmedKey) {
        window.localStorage.setItem(STORAGE_GEMINI_KEY, trimmedKey);
      }
      window.localStorage.setItem(STORAGE_GEMINI_MODEL, geminiModel);
    } catch {
      // Ignore storage error
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch("/api/ai-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          calculatedData: {
            place: locationData?.resolvedPlace ?? customPlaceInput,
            aqi: calcData.aqi,
            categoryCode: calcData.categoryCode,
            dominantPollutant: calcData.dominantPollutant,
            safestWindow: calcData.safestWindow,
            peakWindow: calcData.peakWindow,
            weather: calcData.weather,
            ml: {
              exposureScore: calcData.ml.exposureScore,
              riskLevelCode: calcData.ml.riskLevelCode,
              whatIfDeltas: calcData.ml.whatIfDeltas,
            },
          },
          apiKey: trimmedKey || undefined,
          model: geminiModel,
        }),
      });
      const json = (await res.json()) as AiInsightsApiResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "AI insights request failed.");
      }
      if (!json.enabled) {
        setAiInsights(
          "No API key provided — backend returned { enabled: false }. Paste a Gemini API key above to generate optional AI routines."
        );
      } else {
        setAiInsights(json.insights || "No insights returned.");
      }
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : "Failed to generate AI insights."
      );
    } finally {
      setAiLoading(false);
    }
  };

  const verdict = useMemo(
    () => (calcData ? deriveHeroVerdict(calcData) : null),
    [calcData]
  );

  return (
    <div className="vs-shell">
      {/* Header */}
      <header className="vs-header">
        <div className="vs-container vs-header-inner">
          <div className="vs-brand">
            <div className="vs-logo">VS</div>
            <div>
              <div className="vs-title-row">
                <h1 className="vs-title">VayuSetu</h1>
                <span className="vs-badge vs-badge-crimson">
                  CPCB NAQI + VayuRisk-ML
                </span>
                <span className="vs-badge">Modelled Grid Data (Open-Meteo)</span>
              </div>
              <p className="vs-subtitle">
                Hyperlocal telemetry · Nominatim &amp; OpenAQ · Zero required server API keys
              </p>
            </div>
          </div>

          <div className="vs-row">
            {lastUpdatedIst && (
              <span className="vs-badge vs-mono">{lastUpdatedIst}</span>
            )}
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              disabled={loading}
              onClick={() =>
                void fetchLocationAndCalculate(coords, conditions, customPlaceInput)
              }
            >
              <IconRefresh />
              {loading ? "Syncing..." : "Refresh"}
            </button>
          </div>
        </div>
      </header>

      <main className="vs-container vs-main">
        {/* 1. Location & Nearest Monitoring Center Bar */}
        <section className="vs-card">
          <div className="vs-between">
            <div>
              <h2 className="vs-section-title">
                Location &amp; Nearest Monitoring Center
              </h2>
              <p className="vs-section-sub">
                Resolve any village, campus, or city via OpenStreetMap Nominatim + OpenAQ v3, or save custom labels locally.
              </p>
            </div>
            <button
              type="button"
              className="vs-btn vs-btn-crimson"
              disabled={locatingGps || loading}
              onClick={handleUseCurrentLocation}
            >
              <IconMapPin />
              {locatingGps ? "Locating..." : "Use My Current Location"}
            </button>
          </div>

          <div
            className="vs-row"
            style={{ marginTop: 14, alignItems: "flex-end" }}
          >
            <div style={{ flex: "1 1 280px" }}>
              <label htmlFor="custom-place-input" className="vs-label">
                Custom Place Name / Search Query
              </label>
              <input
                id="custom-place-input"
                type="text"
                className="vs-input"
                value={customPlaceInput}
                onChange={(e) => setCustomPlaceInput(e.target.value)}
                placeholder="Type village, campus, city or custom label..."
              />
            </div>
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              disabled={loading || customPlaceInput.trim().length < 2}
              onClick={() => void handleFindPlaceByName()}
            >
              Find Place
            </button>
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              disabled={customPlaceInput.trim().length === 0}
              onClick={handleSaveCurrentPlace}
            >
              Save Place
            </button>
          </div>

          {/* 4 Quick Cities + Saved Places in localStorage */}
          <div className="vs-row" style={{ marginTop: 12 }}>
            <span className="vs-label" style={{ marginBottom: 0 }}>
              Quick Cities:
            </span>
            {QUICK_CITIES.map((city) => {
              const active =
                Math.abs(coords.lat - city.lat) < 0.01 &&
                Math.abs(coords.lon - city.lon) < 0.01;
              return (
                <button
                  key={city.name}
                  type="button"
                  className={`vs-pill ${active ? "vs-pill-active" : ""}`}
                  onClick={() =>
                    void fetchLocationAndCalculate(
                      { lat: city.lat, lon: city.lon },
                      conditions,
                      city.name
                    )
                  }
                >
                  {city.name}
                </button>
              );
            })}
          </div>

          {savedPlaces.length > 0 && (
            <div className="vs-row" style={{ marginTop: 10 }}>
              <span className="vs-label" style={{ marginBottom: 0 }}>
                Saved Places:
              </span>
              {savedPlaces.map((sp) => (
                <span key={sp.id} className="vs-pill" style={{ paddingRight: 8 }}>
                  <button
                    type="button"
                    style={{
                      background: "none",
                      border: "none",
                      color: "inherit",
                      font: "inherit",
                      cursor: "pointer",
                      padding: 0,
                    }}
                    onClick={() =>
                      void fetchLocationAndCalculate(
                        { lat: sp.latitude, lon: sp.longitude },
                        conditions,
                        sp.customName
                      )
                    }
                  >
                    {sp.customName}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${sp.customName}`}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#fca5a5",
                      cursor: "pointer",
                      fontWeight: 800,
                      padding: "0 2px",
                    }}
                    onClick={() => handleRemoveSavedPlace(sp.id)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Resolved Place & Nearest Station Summary */}
          <div className="vs-grid-2" style={{ marginTop: 14 }}>
            <div className="vs-col-6 vs-card-tight">
              <div className="vs-row" style={{ justifyContent: "space-between" }}>
                <span className="vs-label" style={{ marginBottom: 0 }}>
                  Resolved Place
                </span>
                {locationData && (
                  <span className="vs-badge" style={{ textTransform: "uppercase" }}>
                    {locationData.resolvedPlace.areaType}
                  </span>
                )}
              </div>
              <div style={{ marginTop: 6, fontWeight: 700, fontSize: 15 }}>
                {locationData
                  ? `${locationData.resolvedPlace.locality}${
                      locationData.resolvedPlace.district
                        ? `, ${locationData.resolvedPlace.district}`
                        : ""
                    }`
                  : customPlaceInput}
              </div>
              <div className="vs-mono" style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>
                {locationData
                  ? `${locationData.resolvedPlace.state ?? ""} ${
                      locationData.resolvedPlace.country
                    } · `
                  : ""}
                {coords.lat.toFixed(4)}°, {coords.lon.toFixed(4)}°
              </div>
            </div>

            <div className="vs-col-6 vs-card-tight">
              <div className="vs-row" style={{ gap: 6 }}>
                <IconRadio size={14} />
                <span className="vs-label" style={{ marginBottom: 0 }}>
                  Nearest Ground Monitoring Center (OpenAQ v3)
                </span>
              </div>
              {locationData?.nearestCenter ? (
                <>
                  <div style={{ marginTop: 6, fontWeight: 700, fontSize: 15 }}>
                    {locationData.nearestCenter.name}
                  </div>
                  <div className="vs-mono" style={{ fontSize: 12, color: "#6ee7b7", marginTop: 2 }}>
                    {locationData.nearestCenter.distanceKm} km away ·{" "}
                    {locationData.nearestCenter.provider} (
                    {locationData.nearestCenter.latitude},{" "}
                    {locationData.nearestCenter.longitude})
                  </div>
                </>
              ) : (
                <div style={{ marginTop: 6, fontSize: 12, color: "#94a3b8" }}>
                  No OpenAQ v3 station data returned within 25 km (OpenAQ key not set; using Open-Meteo grid telemetry).
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 2. Saved Profiles & Conditional Conditions (localStorage) */}
        <section className="vs-card">
          <div className="vs-between">
            <div>
              <h2 className="vs-section-title">
                Saved Profiles &amp; Optional Exposure Conditions
              </h2>
              <p className="vs-section-sub">
                Switch saved profiles or pick a routine mode; every field is optional and recalculates live via POST /api/calculate.
              </p>
            </div>
            <div className="vs-row">
              {(
                [
                  { id: "home", label: "I'm at Home" },
                  { id: "outside", label: "Heading Outside" },
                  { id: "custom", label: "Custom (All Options)" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`vs-pill ${
                    conditions.modePill === m.id ? "vs-pill-active" : ""
                  }`}
                  onClick={() => updateConditionAndRecalculate({ modePill: m.id })}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="vs-row" style={{ marginTop: 12 }}>
            <span className="vs-label" style={{ marginBottom: 0 }}>
              Saved Profiles:
            </span>
            {savedProfiles.map((prof) => (
              <button
                key={prof.id}
                type="button"
                className={`vs-pill ${
                  activeProfileId === prof.id ? "vs-pill-active" : ""
                }`}
                onClick={() => handleApplySavedProfile(prof)}
              >
                {prof.name}
              </button>
            ))}
            <div className="vs-row" style={{ gap: 6 }}>
              <input
                type="text"
                className="vs-input"
                style={{ width: 170, padding: "5px 10px", fontSize: 12 }}
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="New profile name..."
              />
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                style={{ padding: "5px 10px", fontSize: 12 }}
                disabled={!newProfileName.trim()}
                onClick={handleSaveNewProfile}
              >
                Save Profile
              </button>
            </div>
          </div>

          <div className="vs-grid-3" style={{ marginTop: 14 }}>
            <div>
              <label htmlFor="cond-who" className="vs-label">
                whoFor (Optional)
              </label>
              <select
                id="cond-who"
                className="vs-select"
                value={conditions.whoFor}
                onChange={(e) =>
                  updateConditionAndRecalculate({
                    whoFor: e.target.value as VulnerabilityProfile | "",
                  })
                }
              >
                <option value="">Default Adult</option>
                <option value="children">Children</option>
                <option value="senior_respiratory">Senior / Respiratory</option>
                <option value="commuter">Daily Commuter</option>
                <option value="athlete_student">Student / Athlete</option>
              </select>
            </div>

            <div>
              <label htmlFor="cond-travel" className="vs-label">
                travelMode (Optional)
              </label>
              <select
                id="cond-travel"
                className="vs-select"
                value={conditions.travelMode}
                onChange={(e) =>
                  updateConditionAndRecalculate({
                    travelMode: e.target.value as CommuteMode | "",
                  })
                }
              >
                <option value="">Default (Metro / Bus)</option>
                <option value="two_wheeler">Two-Wheeler</option>
                <option value="solo_car">Solo Car</option>
                <option value="carpool">Carpool</option>
                <option value="metro_bus">Metro / Bus</option>
                <option value="wfh">Work from Home</option>
              </select>
            </div>

            <div>
              <label htmlFor="cond-hours" className="vs-label">
                outdoorHours (Optional)
              </label>
              <input
                id="cond-hours"
                type="number"
                min={0.5}
                max={12}
                step={0.5}
                className="vs-input"
                value={conditions.outdoorHours}
                onChange={(e) =>
                  updateConditionAndRecalculate({ outdoorHours: e.target.value })
                }
                placeholder="Default 1.5h"
              />
            </div>
          </div>

          <div className="vs-row" style={{ marginTop: 12 }}>
            <label className="vs-toggle-row" style={{ flex: "1 1 220px" }}>
              <span>hasN95 (Wearing N95/FFP2 outdoors)</span>
              <input
                type="checkbox"
                className="vs-checkbox"
                checked={conditions.hasN95}
                onChange={(e) =>
                  updateConditionAndRecalculate({ hasN95: e.target.checked })
                }
              />
            </label>
            <label className="vs-toggle-row" style={{ flex: "1 1 220px" }}>
              <span>hasPurifier (Indoor HEPA purifier active)</span>
              <input
                type="checkbox"
                className="vs-checkbox"
                checked={conditions.hasPurifier}
                onChange={(e) =>
                  updateConditionAndRecalculate({ hasPurifier: e.target.checked })
                }
              />
            </label>
          </div>
        </section>

        {errorMsg && (
          <div role="alert" className="vs-error-box">
            <div>
              <strong>Live Calculation Error:</strong> {errorMsg}
            </div>
            <button
              type="button"
              className="vs-btn vs-btn-crimson"
              onClick={() =>
                void fetchLocationAndCalculate(coords, conditions, customPlaceInput)
              }
            >
              Retry
            </button>
          </div>
        )}

        {/* 3. Hero Verdict & Telemetry Cards */}
        {calcData && verdict && (
          <>
            <section className="vs-card">
              <div className="vs-between">
                <div style={{ maxWidth: 640 }}>
                  <div className="vs-row" style={{ gap: 10 }}>
                    <span
                      className={`vs-badge ${verdict.badgeClass}`}
                      style={{ fontSize: 13, padding: "6px 13px" }}
                    >
                      {verdict.label === "GOOD" && <IconShieldCheck size={16} />}
                      {verdict.label === "CAUTION" && <IconAlertTriangle size={16} />}
                      {verdict.label === "NOT GOOD" && <IconOctagonAlert size={16} />}
                      VERDICT: {verdict.label}
                    </span>
                    <span className="vs-badge vs-mono">
                      {calcData.categoryCode}
                    </span>
                    <span className="vs-badge">
                      Dominant: {POLLUTANT_DISPLAY[calcData.dominantPollutant]}
                    </span>
                  </div>
                  <h2 style={{ margin: "12px 0 4px", fontSize: 22, fontWeight: 800 }}>
                    CPCB AQI {calcData.aqi} · {locationData?.resolvedPlace.locality ?? customPlaceInput}
                  </h2>
                  <p style={{ margin: 0, fontSize: 13, color: "#cbd5e1" }}>
                    {verdict.detail} Modelled ambient telemetry via Open-Meteo; personal exposure via Local Model Estimate.
                  </p>
                </div>

                <div className="vs-grid-4" style={{ flex: "1 1 420px" }}>
                  <div className="vs-card-tight">
                    <div className="vs-label">CPCB AQI</div>
                    <div className="vs-mono" style={{ fontSize: 24, fontWeight: 800, color: "#fca5a5" }}>
                      {calcData.aqi}
                    </div>
                  </div>
                  <div className="vs-card-tight">
                    <div className="vs-label">
                      <IconThermometer size={12} /> Temp
                    </div>
                    <div className="vs-mono" style={{ fontSize: 20, fontWeight: 700 }}>
                      {calcData.weather.temperatureC !== null
                        ? `${calcData.weather.temperatureC.toFixed(1)}°C`
                        : "—"}
                    </div>
                  </div>
                  <div className="vs-card-tight">
                    <div className="vs-label">
                      <IconDroplet size={12} /> Humidity
                    </div>
                    <div className="vs-mono" style={{ fontSize: 20, fontWeight: 700 }}>
                      {calcData.weather.relativeHumidityPct !== null
                        ? `${calcData.weather.relativeHumidityPct}%`
                        : "—"}
                    </div>
                  </div>
                  <div className="vs-card-tight">
                    <div className="vs-label">
                      <IconWind size={12} /> Wind
                    </div>
                    <div className="vs-mono" style={{ fontSize: 20, fontWeight: 700 }}>
                      {calcData.weather.windSpeedKmh !== null
                        ? `${calcData.weather.windSpeedKmh.toFixed(1)} km/h`
                        : "—"}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 4. Three Dynamic Pure-SVG Charts */}
            <div className="vs-grid-2">
              <div className="vs-col-7">
                <ForecastTrendSvg
                  hourlySeries={calcData.hourlySeries}
                  safestWindow={calcData.safestWindow}
                  peakWindow={calcData.peakWindow}
                />
              </div>
              <div className="vs-col-5">
                <PollutantSubIndexSvg
                  pollutants={calcData.pollutants}
                  dominantPollutant={calcData.dominantPollutant}
                />
              </div>
            </div>

            <VayuRiskGaugeAndSimulator ml={calcData.ml} />

            {/* 5. Optional Client-Side AI Connect Drawer (localStorage) */}
            <section className="vs-card">
              <div className="vs-between">
                <div>
                  <h3 className="vs-section-title">
                    Optional Client-Side AI Insights
                  </h3>
                  <p className="vs-section-sub">
                    Your Gemini API key stays strictly in browser localStorage and is never stored on the server.
                  </p>
                </div>
                <button
                  type="button"
                  className="vs-btn vs-btn-ghost"
                  onClick={() => setShowAiDrawer((prev) => !prev)}
                >
                  <IconKey />
                  {showAiDrawer ? "Hide AI Key Drawer" : "Connect AI Key (Optional)"}
                </button>
              </div>

              {showAiDrawer && (
                <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 12 }}>
                  <div className="vs-grid-2">
                    <div className="vs-col-7">
                      <label htmlFor="gemini-key-input" className="vs-label">
                        Gemini API Key (Saved in Browser localStorage Only)
                      </label>
                      <input
                        id="gemini-key-input"
                        type="password"
                        className="vs-input"
                        value={geminiKey}
                        onChange={(e) => setGeminiKey(e.target.value)}
                        placeholder="Paste AIza... key (optional)"
                      />
                    </div>
                    <div className="vs-col-5">
                      <label htmlFor="gemini-model-select" className="vs-label">
                        Gemini Model
                      </label>
                      <select
                        id="gemini-model-select"
                        className="vs-select"
                        value={geminiModel}
                        onChange={(e) => setGeminiModel(e.target.value)}
                      >
                        <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                        <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                      </select>
                    </div>
                  </div>

                  <div className="vs-row">
                    <button
                      type="button"
                      className="vs-btn vs-btn-crimson"
                      disabled={aiLoading}
                      onClick={() => void handleGenerateAiInsights()}
                    >
                      {aiLoading ? "Generating..." : "Generate AI Insights"}
                    </button>
                    {geminiKey && (
                      <button
                        type="button"
                        className="vs-btn vs-btn-ghost"
                        onClick={() => {
                          setGeminiKey("");
                          setAiInsights(null);
                          setAiError(null);
                          try {
                            window.localStorage.removeItem(STORAGE_GEMINI_KEY);
                          } catch {
                            // Ignore
                          }
                        }}
                      >
                        Clear Key
                      </button>
                    )}
                  </div>

                  {aiError && (
                    <div className="vs-error-box">
                      <span>{aiError}</span>
                    </div>
                  )}

                  {aiInsights && <div className="vs-ai-output">{aiInsights}</div>}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
