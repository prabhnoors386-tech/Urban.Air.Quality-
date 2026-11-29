import { locationCache } from "@/lib/cache";
import type {
  LocationResponse,
  NearestCenter,
  ResolvedPlace,
  TelemetryFallbackInfo,
} from "@/lib/types";
import {
  classifyOsmAreaType,
  fetchJsonStatus,
  fetchJsonWithTimeout,
  NOMINATIM_USER_AGENT,
  type OsmAddressFields,
} from "@/services/http";

const OPENAQ_RADIUS_METERS = 25000;
const OPENAQ_RADIUS_KM = 25;

interface NominatimReversePayload {
  name?: string;
  category?: string;
  type?: string;
  address?: OsmAddressFields;
}

interface OpenAqLocationItem {
  id?: number;
  name?: string;
  distance?: number;
  coordinates?: {
    latitude?: number;
    longitude?: number;
  };
  provider?: { name?: string } | null;
  owner?: { name?: string } | null;
}

interface OpenAqResponsePayload {
  results?: OpenAqLocationItem[];
}

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * earthRadiusKm * Math.asin(Math.sqrt(a))).toFixed(2));
}

async function fetchNominatimPlace(
  lat: number,
  lon: number
): Promise<ResolvedPlace> {
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", lat.toFixed(5));
  url.searchParams.set("lon", lon.toFixed(5));
  url.searchParams.set("zoom", "16");
  url.searchParams.set("addressdetails", "1");

  const data = await fetchJsonWithTimeout<NominatimReversePayload>(
    url.toString(),
    {
      headers: {
        "User-Agent": NOMINATIM_USER_AGENT,
        Accept: "application/json",
      },
    }
  );

  const addr = data.address ?? {};
  const locality =
    addr.university ||
    addr.college ||
    addr.amenity ||
    addr.village ||
    addr.hamlet ||
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.town ||
    addr.city ||
    data.name ||
    addr.state_district ||
    addr.county ||
    `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

  return {
    locality,
    district: addr.state_district || addr.county || addr.city_district || null,
    state: addr.state || null,
    country: addr.country || null,
    areaType: classifyOsmAreaType(data.type, data.category, addr, locality),
  };
}

interface OpenAqLookupResult {
  nearestCenter: NearestCenter | null;
  telemetryFallback: TelemetryFallbackInfo;
}

function buildGridFallback(
  status: TelemetryFallbackInfo["status"],
  message: string
): TelemetryFallbackInfo {
  return {
    status,
    mode: "MODELLED_GRID_FALLBACK",
    radiusKm: OPENAQ_RADIUS_KM,
    provider: "Open-Meteo Modelled Grid",
    message,
  };
}

async function fetchOpenAqNearestCenter(
  lat: number,
  lon: number,
  optionalOpenAqKey?: string
): Promise<OpenAqLookupResult> {
  const url = `https://api.openaq.org/v3/locations?coordinates=${lat.toFixed(5)},${lon.toFixed(5)}&radius=${OPENAQ_RADIUS_METERS}&limit=3`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (optionalOpenAqKey?.trim()) {
    headers["X-API-Key"] = optionalOpenAqKey.trim();
  }

  try {
    const res = await fetchJsonStatus<OpenAqResponsePayload>(url, { headers });
    if (res.status === 401 || res.status === 403) {
      return {
        nearestCenter: null,
        telemetryFallback: buildGridFallback(
          "OPENAQ_KEY_NOT_CONFIGURED",
          "OpenAQ v3 key not supplied; using live Open-Meteo modelled grid telemetry."
        ),
      };
    }

    if (!res.ok || !res.data) {
      return {
        nearestCenter: null,
        telemetryFallback: buildGridFallback(
          "OPENAQ_UNAVAILABLE",
          "OpenAQ station index unavailable; using live Open-Meteo modelled grid telemetry."
        ),
      };
    }

    const candidates: NearestCenter[] = [];
    for (const item of res.data.results ?? []) {
      const cLat = item.coordinates?.latitude;
      const cLon = item.coordinates?.longitude;
      if (typeof cLat !== "number" || typeof cLon !== "number") continue;

      const distanceKm =
        typeof item.distance === "number" && Number.isFinite(item.distance)
          ? Number((item.distance / 1000).toFixed(2))
          : haversineKm(lat, lon, cLat, cLon);

      candidates.push({
        name: item.name || `OpenAQ Station ${item.id ?? ""}`.trim(),
        distanceKm,
        latitude: Number(cLat.toFixed(5)),
        longitude: Number(cLon.toFixed(5)),
        provider: item.provider?.name || item.owner?.name || "OpenAQ v3",
      });
    }

    if (candidates.length === 0) {
      return {
        nearestCenter: null,
        telemetryFallback: buildGridFallback(
          "NO_STATION_WITHIN_25KM",
          "No OpenAQ monitoring station found within 25 km; using live Open-Meteo modelled grid."
        ),
      };
    }

    candidates.sort((a, b) => a.distanceKm - b.distanceKm);
    const nearest = candidates[0];
    return {
      nearestCenter: nearest,
      telemetryFallback: {
        status: "STATION_FOUND",
        mode: "STATION_AND_GRID",
        radiusKm: OPENAQ_RADIUS_KM,
        provider: nearest.provider,
        message: `Nearest reference station ${nearest.name} (${nearest.distanceKm} km away) alongside Open-Meteo grid telemetry.`,
      },
    };
  } catch {
    return {
      nearestCenter: null,
      telemetryFallback: buildGridFallback(
        "OPENAQ_UNAVAILABLE",
        "OpenAQ lookup timed out; using live Open-Meteo modelled grid telemetry."
      ),
    };
  }
}

export async function resolveLocationAndCenter(
  lat: number,
  lon: number,
  optionalOpenAqKey?: string
): Promise<LocationResponse> {
  const cacheKey = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (!optionalOpenAqKey) {
    const cached = locationCache.get(cacheKey) as LocationResponse | undefined;
    if (cached) return cached;
  }

  const [resolvedPlace, stationLookup] = await Promise.all([
    fetchNominatimPlace(lat, lon),
    fetchOpenAqNearestCenter(lat, lon, optionalOpenAqKey),
  ]);

  const payload: LocationResponse = {
    resolvedPlace,
    nearestCenter: stationLookup.nearestCenter,
    telemetryFallback: stationLookup.telemetryFallback,
  };

  if (!optionalOpenAqKey) {
    locationCache.set(cacheKey, payload);
  }
  return payload;
}
