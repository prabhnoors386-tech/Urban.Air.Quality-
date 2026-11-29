import { geocodeCache } from "@/lib/cache";
import { DEFAULT_COUNTRY } from "@/lib/indianDefaults";
import type { GeocodeSearchResult } from "@/lib/types";
import {
  classifyOsmAreaType,
  dedupeStrings,
  fetchJsonWithTimeout,
  NOMINATIM_USER_AGENT,
  type OsmAddressFields,
} from "@/services/http";

const CAMPUS_ACRONYMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bgndu\b/i, "Guru Nanak Dev University"],
  [/\bbhu\b/i, "Banaras Hindu University"],
  [/\bamu\b/i, "Aligarh Muslim University"],
  [/\bjnu\b/i, "Jawaharlal Nehru University"],
  [/\bpu\b/i, "Panjab University"],
  [/\bdu\b/i, "University of Delhi"],
];

interface NominatimSearchItem {
  place_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  address?: OsmAddressFields;
}

interface OpenMeteoGeocodeItem {
  id?: number;
  name?: string;
  latitude?: number;
  longitude?: number;
  country?: string;
  admin1?: string;
  admin2?: string;
  feature_code?: string;
}

interface RankedCandidate {
  result: GeocodeSearchResult;
  score: number;
}

function scoreCandidate(
  result: GeocodeSearchResult,
  queryLower: string,
  osmType?: string,
  osmCategory?: string
): number {
  let score = 0;
  const nameLower = result.name.toLowerCase();
  if (nameLower === queryLower) score += 50;
  else if (nameLower.startsWith(queryLower)) score += 30;
  else if (result.displayLabel.toLowerCase().includes(queryLower)) score += 15;

  if (result.areaType === "campus") score += 28;
  else if (result.areaType === "village") score += 26;
  else if (result.areaType === "town") score += 16;
  else if (result.areaType === "city") score += 14;

  if (osmCategory === "railway" || osmType === "station" || osmType === "stop") {
    score -= 22;
  }
  if (osmType === "university" || osmType === "village") {
    score += 18;
  }
  if (result.country.toLowerCase() === DEFAULT_COUNTRY.toLowerCase()) {
    score += 12;
  }
  if (result.source === "nominatim") score += 6;
  return score;
}

async function queryNominatim(
  query: string,
  queryLower: string
): Promise<RankedCandidate[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "8");

  const items = await fetchJsonWithTimeout<NominatimSearchItem[]>(url.toString(), {
    headers: {
      "User-Agent": NOMINATIM_USER_AGENT,
      Accept: "application/json",
    },
  });

  const ranked: RankedCandidate[] = [];
  for (const item of items) {
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const addr = item.address ?? {};
    const name =
      item.name ||
      addr.university ||
      addr.college ||
      addr.amenity ||
      addr.village ||
      addr.hamlet ||
      addr.town ||
      addr.city ||
      query;

    const district = addr.state_district || addr.county || addr.city_district || null;
    const state = addr.state || null;
    const country = addr.country || "Unknown";
    const labelParts = dedupeStrings([
      name,
      addr.suburb || addr.neighbourhood,
      district ?? undefined,
      state ?? undefined,
      country,
    ]);

    const result: GeocodeSearchResult = {
      id: `nom-${item.place_id ?? `${lat.toFixed(4)}-${lon.toFixed(4)}`}`,
      name,
      displayLabel: labelParts.join(", ") || item.display_name || name,
      areaType: classifyOsmAreaType(item.type, item.category, addr, name),
      district,
      state,
      country,
      latitude: Number(lat.toFixed(5)),
      longitude: Number(lon.toFixed(5)),
      source: "nominatim",
    };

    ranked.push({
      result,
      score: scoreCandidate(result, queryLower, item.type, item.category),
    });
  }

  return ranked;
}

async function queryOpenMeteo(
  query: string,
  queryLower: string
): Promise<RankedCandidate[]> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", query);
  url.searchParams.set("count", "6");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");

  const payload = await fetchJsonWithTimeout<{ results?: OpenMeteoGeocodeItem[] }>(
    url.toString()
  );

  const ranked: RankedCandidate[] = [];
  for (const item of payload.results ?? []) {
    if (
      typeof item.latitude !== "number" ||
      typeof item.longitude !== "number" ||
      !item.name
    ) {
      continue;
    }

    const district = item.admin2 || null;
    const state = item.admin1 || null;
    const country = item.country || "Unknown";
    const labelParts = dedupeStrings([
      item.name,
      district ?? undefined,
      state ?? undefined,
      country,
    ]);
    const isTown =
      Boolean(item.feature_code?.startsWith("PPL")) &&
      item.feature_code !== "PPLC" &&
      !district;

    const result: GeocodeSearchResult = {
      id: `om-${item.id ?? `${item.latitude}-${item.longitude}`}`,
      name: item.name,
      displayLabel: labelParts.join(", "),
      areaType: isTown ? "town" : "city",
      district,
      state,
      country,
      latitude: Number(item.latitude.toFixed(5)),
      longitude: Number(item.longitude.toFixed(5)),
      source: "open-meteo",
    };

    ranked.push({ result, score: scoreCandidate(result, queryLower) });
  }

  return ranked;
}

export async function searchLocations(
  query: string
): Promise<GeocodeSearchResult[]> {
  const cleanQuery = query.trim();
  const queryLower = cleanQuery.toLowerCase();
  const cached = geocodeCache.get(queryLower) as
    | GeocodeSearchResult[]
    | undefined;
  if (cached) return cached;

  const [nomSettled, omSettled] = await Promise.allSettled([
    queryNominatim(cleanQuery, queryLower),
    queryOpenMeteo(cleanQuery, queryLower),
  ]);

  if (nomSettled.status === "rejected" && omSettled.status === "rejected") {
    throw new Error("Both Nominatim and Open-Meteo geocoding services failed.");
  }

  const candidates: RankedCandidate[] = [
    ...(nomSettled.status === "fulfilled" ? nomSettled.value : []),
    ...(omSettled.status === "fulfilled" ? omSettled.value : []),
  ];

  if (candidates.length === 0) {
    let expanded = cleanQuery;
    for (const [pattern, replacement] of CAMPUS_ACRONYMS) {
      if (pattern.test(expanded)) {
        expanded = expanded.replace(pattern, replacement);
      }
    }
    if (expanded !== cleanQuery) {
      try {
        candidates.push(...(await queryNominatim(expanded, queryLower)));
      } catch {
        // Keep empty list when retry fails
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const unique: GeocodeSearchResult[] = [];
  for (const { result } of candidates) {
    const overlap = unique.some(
      (existing) =>
        Math.abs(existing.latitude - result.latitude) < 0.008 &&
        Math.abs(existing.longitude - result.longitude) < 0.008 &&
        existing.name.toLowerCase() === result.name.toLowerCase()
    );
    if (!overlap) unique.push(result);
  }

  const sliced = unique.slice(0, 8);
  if (sliced.length > 0) {
    geocodeCache.set(queryLower, sliced);
  }
  return sliced;
}
