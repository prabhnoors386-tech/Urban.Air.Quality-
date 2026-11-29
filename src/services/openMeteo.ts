import { computeRollingCpcbNaqi } from "@/lib/aqi";
import {
  nominatimCache,
  openAqCache,
  telemetryCache,
} from "@/lib/cache";
import type {
  AreaType,
  HourlyMetricPoint,
  HourlyPollutantRow,
  LocationApiResponse,
  NaqiResult,
  NearestCenter,
  ResolvedPlace,
  WeatherMetrics,
} from "@/lib/types";

const USER_AGENT = "VayuSetu/1.0 (hyperlocal-air-api-engine)";
const FETCH_TIMEOUT_MS = 8000;

interface NominatimAddress {
  village?: string;
  hamlet?: string;
  suburb?: string;
  neighbourhood?: string;
  quarter?: string;
  university?: string;
  college?: string;
  school?: string;
  amenity?: string;
  town?: string;
  city?: string;
  county?: string;
  state_district?: string;
  state?: string;
  country?: string;
}

export interface NominatimReversePayload {
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  address?: NominatimAddress;
}

export interface OpenAqLocationsPayload {
  results?: Array<{
    id?: number;
    name?: string | null;
    distance?: number | null; // meters
    coordinates?: {
      latitude?: number;
      longitude?: number;
    } | null;
    provider?: {
      name?: string | null;
    } | null;
  }>;
}

interface OpenMeteoAirResponse {
  current?: {
    time?: string;
  };
  hourly?: {
    time?: string[];
    pm10?: Array<number | null>;
    pm2_5?: Array<number | null>;
    carbon_monoxide?: Array<number | null>;
    nitrogen_dioxide?: Array<number | null>;
    sulphur_dioxide?: Array<number | null>;
    ozone?: Array<number | null>;
  };
}

interface OpenMeteoWeatherResponse {
  current?: {
    time?: string;
    temperature_2m?: number | null;
    relative_humidity_2m?: number | null;
    wind_speed_10m?: number | null;
    surface_pressure?: number | null;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    relative_humidity_2m?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
    surface_pressure?: Array<number | null>;
  };
}

export interface CalculatedTelemetryBundle {
  naqi: NaqiResult;
  weather: WeatherMetrics;
  hourlySeries: HourlyMetricPoint[];
}

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
}

function classifyAreaType(
  rawType?: string,
  rawCategory?: string,
  address?: NominatimAddress,
  localityHint?: string
): AreaType {
  const joined = `${rawType ?? ""} ${rawCategory ?? ""} ${address?.amenity ?? ""} ${localityHint ?? ""}`.toLowerCase();
  if (
    address?.university ||
    address?.college ||
    /\b(university|college|campus|institute|iit|nit|iim|iiit)\b/.test(joined)
  ) {
    return "campus";
  }
  if (
    address?.village ||
    address?.hamlet ||
    /\b(village|hamlet|gram|panchayat)\b/.test(joined)
  ) {
    return "village";
  }
  if (address?.town || /\btown\b/.test(joined)) {
    return "town";
  }
  if (address?.city || address?.suburb || /\b(city|administrative)\b/.test(joined)) {
    return "city";
  }
  return "region";
}

export function parseNominatimPlace(
  data: NominatimReversePayload,
  lat: number,
  lon: number
): ResolvedPlace {
  const addr = data.address ?? {};
  const locality =
    addr.university ||
    addr.college ||
    addr.amenity ||
    addr.village ||
    addr.hamlet ||
    addr.suburb ||
    addr.neighbourhood ||
    addr.town ||
    addr.city ||
    data.name ||
    addr.state_district ||
    addr.county ||
    `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

  const district =
    addr.state_district ||
    addr.county ||
    (addr.city && addr.city !== locality ? addr.city : null) ||
    null;

  return {
    locality,
    district,
    state: addr.state ?? null,
    country: addr.country ?? "Unknown",
    areaType: classifyAreaType(data.type, data.category, addr, locality),
  };
}

export function parseOpenAqNearestCenter(
  payload: OpenAqLocationsPayload,
  originLat: number,
  originLon: number
): NearestCenter | null {
  const items = payload.results ?? [];
  const valid = items.filter(
    (item) =>
      typeof item.coordinates?.latitude === "number" &&
      typeof item.coordinates?.longitude === "number"
  );

  if (valid.length === 0) {
    return null;
  }

  let best: NearestCenter | null = null;
  for (const item of valid) {
    const cLat = item.coordinates!.latitude!;
    const cLon = item.coordinates!.longitude!;
    const distanceKm =
      typeof item.distance === "number" && Number.isFinite(item.distance)
        ? Number((item.distance / 1000).toFixed(2))
        : haversineKm(originLat, originLon, cLat, cLon);

    const candidate: NearestCenter = {
      name: item.name?.trim() || `OpenAQ Station ${item.id ?? ""}`.trim(),
      distanceKm,
      latitude: Number(cLat.toFixed(5)),
      longitude: Number(cLon.toFixed(5)),
      provider: item.provider?.name?.trim() || "OpenAQ",
    };

    if (!best || candidate.distanceKm < best.distanceKm) {
      best = candidate;
    }
  }

  return best;
}

async function fetchNominatimPlace(lat: number, lon: number): Promise<ResolvedPlace> {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = nominatimCache.get(key) as ResolvedPlace | undefined;
  if (cached) return cached;

  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", lat.toFixed(5));
  url.searchParams.set("lon", lon.toFixed(5));
  url.searchParams.set("zoom", "16");
  url.searchParams.set("addressdetails", "1");

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Nominatim reverse-geocoding failed (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as NominatimReversePayload;
  const resolved = parseNominatimPlace(data, lat, lon);
  nominatimCache.set(key, resolved);
  return resolved;
}

async function fetchOpenAqNearestCenter(
  lat: number,
  lon: number,
  openAqApiKey?: string
): Promise<NearestCenter | null> {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}:${openAqApiKey ? "auth" : "anon"}`;
  if (openAqCache.has(key)) {
    return (openAqCache.get(key) as NearestCenter | null) ?? null;
  }

  const url = `https://api.openaq.org/v3/locations?coordinates=${lat.toFixed(5)},${lon.toFixed(5)}&radius=25000&limit=3`;
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Accept: "application/json",
  };
  if (openAqApiKey) {
    headers["X-API-Key"] = openAqApiKey;
  }

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store",
  });

  if (!res.ok) {
    return null;
  }

  const json = (await res.json()) as OpenAqLocationsPayload;
  const center = parseOpenAqNearestCenter(json, lat, lon);
  openAqCache.set(key, center);
  return center;
}

export interface ForwardPlaceMatch {
  name: string;
  displayName: string;
  latitude: number;
  longitude: number;
  areaType: AreaType;
}

export async function forwardGeocodePlace(
  query: string
): Promise<ForwardPlaceMatch | null> {
  const clean = query.trim();
  if (clean.length < 2) return null;

  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", clean);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "3");

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Nominatim search failed (HTTP ${res.status}).`);
  }

  const list = (await res.json()) as Array<{
    lat?: string;
    lon?: string;
    name?: string;
    display_name?: string;
    type?: string;
    category?: string;
    address?: NominatimAddress;
  }>;

  const hit = list[0];
  if (!hit) return null;
  const lat = Number(hit.lat);
  const lon = Number(hit.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  return {
    name: hit.name || clean,
    displayName: hit.display_name || clean,
    latitude: Number(lat.toFixed(5)),
    longitude: Number(lon.toFixed(5)),
    areaType: classifyAreaType(hit.type, hit.category, hit.address, hit.name),
  };
}

export async function resolveLocationAndNearestCenter(
  lat: number,
  lon: number,
  openAqApiKey?: string
): Promise<LocationApiResponse> {
  const [nominatimSettled, openAqSettled] = await Promise.allSettled([
    fetchNominatimPlace(lat, lon),
    fetchOpenAqNearestCenter(lat, lon, openAqApiKey),
  ]);

  if (nominatimSettled.status === "rejected") {
    throw nominatimSettled.reason instanceof Error
      ? nominatimSettled.reason
      : new Error("Nominatim reverse-geocoding failed.");
  }

  const nearestCenter =
    openAqSettled.status === "fulfilled" ? openAqSettled.value : null;

  return {
    resolvedPlace: nominatimSettled.value,
    nearestCenter,
  };
}

export async function fetchLiveAirAndWeather(
  lat: number,
  lon: number
): Promise<CalculatedTelemetryBundle> {
  const cacheKey = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = telemetryCache.get(cacheKey) as
    | CalculatedTelemetryBundle
    | undefined;
  if (cached) {
    return cached;
  }

  const airUrl = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
  airUrl.searchParams.set("latitude", lat.toFixed(5));
  airUrl.searchParams.set("longitude", lon.toFixed(5));
  airUrl.searchParams.set("current", "pm2_5");
  airUrl.searchParams.set(
    "hourly",
    "pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,ozone,carbon_monoxide"
  );
  airUrl.searchParams.set("past_days", "2");
  airUrl.searchParams.set("forecast_days", "2");
  airUrl.searchParams.set("timezone", "Asia/Kolkata");

  const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
  weatherUrl.searchParams.set("latitude", lat.toFixed(5));
  weatherUrl.searchParams.set("longitude", lon.toFixed(5));
  weatherUrl.searchParams.set(
    "current",
    "temperature_2m,relative_humidity_2m,wind_speed_10m,surface_pressure"
  );
  weatherUrl.searchParams.set(
    "hourly",
    "temperature_2m,relative_humidity_2m,wind_speed_10m,surface_pressure"
  );
  weatherUrl.searchParams.set("past_days", "2");
  weatherUrl.searchParams.set("forecast_days", "2");
  weatherUrl.searchParams.set("timezone", "Asia/Kolkata");

  const [airRes, weatherRes] = await Promise.all([
    fetch(airUrl.toString(), {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    }),
    fetch(weatherUrl.toString(), {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    }),
  ]);

  if (!airRes.ok) {
    throw new Error(
      `Open-Meteo Air Quality request failed (HTTP ${airRes.status}).`
    );
  }
  if (!weatherRes.ok) {
    throw new Error(
      `Open-Meteo Weather request failed (HTTP ${weatherRes.status}).`
    );
  }

  const airJson = (await airRes.json()) as OpenMeteoAirResponse;
  const weatherJson = (await weatherRes.json()) as OpenMeteoWeatherResponse;

  const times = airJson.hourly?.time ?? [];
  if (times.length === 0) {
    throw new Error("Open-Meteo Air Quality returned an empty hourly series.");
  }

  const allRows: HourlyPollutantRow[] = times.map((timeIso, idx) => ({
    timeIso,
    pm2_5: airJson.hourly?.pm2_5?.[idx] ?? null,
    pm10: airJson.hourly?.pm10?.[idx] ?? null,
    nitrogen_dioxide: airJson.hourly?.nitrogen_dioxide?.[idx] ?? null,
    sulphur_dioxide: airJson.hourly?.sulphur_dioxide?.[idx] ?? null,
    ozone: airJson.hourly?.ozone?.[idx] ?? null,
    carbon_monoxide: airJson.hourly?.carbon_monoxide?.[idx] ?? null,
  }));

  const currentHourPrefix = (airJson.current?.time ?? "").slice(0, 13);
  let startIdx = -1;
  if (currentHourPrefix) {
    startIdx = allRows.findIndex((row) => row.timeIso.slice(0, 13) >= currentHourPrefix);
  }
  if (startIdx < 0) {
    startIdx = Math.max(0, Math.min(allRows.length - 1, 24));
  }

  const naqi = computeRollingCpcbNaqi(allRows, startIdx);

  const weatherTimeToIndex = new Map<string, number>();
  (weatherJson.hourly?.time ?? []).forEach((t, idx) => {
    weatherTimeToIndex.set(t, idx);
  });

  const endIdx = Math.min(allRows.length, startIdx + 24);
  const hourlySeries: HourlyMetricPoint[] = [];

  for (let i = startIdx; i < endIdx; i++) {
    const row = allRows[i];
    const hourNaqi = computeRollingCpcbNaqi(allRows, i);
    const wIdx = weatherTimeToIndex.get(row.timeIso);

    hourlySeries.push({
      time: row.timeIso,
      aqi: hourNaqi.aqi,
      categoryCode: hourNaqi.categoryCode,
      dominantPollutant: hourNaqi.dominantPollutant,
      pm2_5: row.pm2_5,
      pm10: row.pm10,
      nitrogen_dioxide: row.nitrogen_dioxide,
      ozone: row.ozone,
      carbon_monoxide: row.carbon_monoxide,
      sulphur_dioxide: row.sulphur_dioxide,
      temperatureC:
        wIdx !== undefined ? (weatherJson.hourly?.temperature_2m?.[wIdx] ?? null) : null,
      relativeHumidityPct:
        wIdx !== undefined
          ? (weatherJson.hourly?.relative_humidity_2m?.[wIdx] ?? null)
          : null,
      windSpeedKmh:
        wIdx !== undefined ? (weatherJson.hourly?.wind_speed_10m?.[wIdx] ?? null) : null,
      surfacePressureHpa:
        wIdx !== undefined ? (weatherJson.hourly?.surface_pressure?.[wIdx] ?? null) : null,
    });
  }

  if (hourlySeries.length === 0) {
    throw new Error("Open-Meteo returned no 24-hour forecast slice.");
  }

  const currentW = weatherJson.current ?? {};
  const weather: WeatherMetrics = {
    temperatureC: currentW.temperature_2m ?? hourlySeries[0]?.temperatureC ?? null,
    relativeHumidityPct:
      currentW.relative_humidity_2m ?? hourlySeries[0]?.relativeHumidityPct ?? null,
    windSpeedKmh: currentW.wind_speed_10m ?? hourlySeries[0]?.windSpeedKmh ?? null,
    surfacePressureHpa:
      currentW.surface_pressure ?? hourlySeries[0]?.surfacePressureHpa ?? null,
  };

  const bundle: CalculatedTelemetryBundle = {
    naqi,
    weather,
    hourlySeries,
  };

  telemetryCache.set(cacheKey, bundle);
  return bundle;
}
