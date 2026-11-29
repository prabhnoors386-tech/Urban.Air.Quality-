import { locationCache } from "@/lib/cache";
import type {
  AreaType,
  LocationResponse,
  NearestCenter,
  ResolvedPlace,
} from "@/lib/types";

const USER_AGENT = "VayuSetu/1.0 (backend-location-service)";
const TIMEOUT_MS = 8000;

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
  city_district?: string;
  state?: string;
  country?: string;
}

interface NominatimReverseResponse {
  name?: string;
  category?: string;
  type?: string;
  address?: NominatimAddress;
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
  return Number((2 * r * Math.asin(Math.sqrt(a))).toFixed(2));
}

function classifyAreaType(
  rawType?: string,
  rawCategory?: string,
  address?: NominatimAddress,
  nameHint?: string
): AreaType {
  const joined = `${rawType ?? ""} ${rawCategory ?? ""} ${address?.amenity ?? ""} ${nameHint ?? ""}`.toLowerCase();
  if (
    address?.university ||
    address?.college ||
    /\b(university|college|campus|institute|iit|nit|iim|iiit)\b/.test(joined)
  ) {
    return "campus";
  }
  if (address?.village || address?.hamlet || /\b(village|hamlet)\b/.test(joined)) {
    return "village";
  }
  if (address?.town || /\btown\b/.test(joined)) {
    return "town";
  }
  if (address?.city || address?.suburb || /\bcity\b/.test(joined)) {
    return "city";
  }
  return "region";
}

async function fetchNominatimReverse(
  lat: number,
  lon: number
): Promise<ResolvedPlace> {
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
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Nominatim reverse-geocode failed (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as NominatimReverseResponse;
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
    areaType: classifyAreaType(data.type, data.category, addr, locality),
  };
}

async function fetchNearestOpenAqCenter(
  lat: number,
  lon: number,
  optionalOpenAqKey?: string
): Promise<NearestCenter | null> {
  const url = `https://api.openaq.org/v3/locations?coordinates=${lat.toFixed(5)},${lon.toFixed(5)}&radius=25000&limit=3`;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (optionalOpenAqKey?.trim()) {
    headers["X-API-Key"] = optionalOpenAqKey.trim();
  }

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });

  if (!res.ok) {
    return null;
  }

  const json = (await res.json()) as { results?: OpenAqLocationItem[] };
  const results = json.results ?? [];
  if (results.length === 0) {
    return null;
  }

  const candidates: NearestCenter[] = [];
  for (const item of results) {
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

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.distanceKm - b.distanceKm);
  return candidates[0];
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

  const [nominatimSettled, openAqSettled] = await Promise.allSettled([
    fetchNominatimReverse(lat, lon),
    fetchNearestOpenAqCenter(lat, lon, optionalOpenAqKey),
  ]);

  if (nominatimSettled.status === "rejected") {
    throw nominatimSettled.reason instanceof Error
      ? nominatimSettled.reason
      : new Error("OpenStreetMap Nominatim reverse-geocoding failed.");
  }

  const resolvedPlace = nominatimSettled.value;
  const nearestCenter =
    openAqSettled.status === "fulfilled" ? openAqSettled.value : null;

  const payload: LocationResponse = {
    resolvedPlace,
    nearestCenter,
  };

  if (!optionalOpenAqKey) {
    locationCache.set(cacheKey, payload);
  }
  return payload;
}
