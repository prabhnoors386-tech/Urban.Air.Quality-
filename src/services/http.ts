import type { AreaType } from "@/lib/types";

export const DEFAULT_HTTP_TIMEOUT_MS = 8000;
export const NOMINATIM_USER_AGENT = "VayuSetu/1.0 (hyperlocal-air-quality-app)";

export interface OsmAddressFields {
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

export async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_HTTP_TIMEOUT_MS
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Upstream HTTP ${response.status} from ${new URL(url).hostname}`);
  }

  return (await response.json()) as T;
}

export async function fetchJsonStatus<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_HTTP_TIMEOUT_MS
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  let data: T | null = null;
  try {
    data = (await response.json()) as T;
  } catch {
    data = null;
  }

  return {
    ok: response.ok,
    status: response.status,
    data,
  };
}

export function classifyOsmAreaType(
  rawType?: string,
  rawCategory?: string,
  address?: OsmAddressFields,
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

export function dedupeStrings(parts: Array<string | undefined>): string[] {
  const result: string[] = [];
  for (const part of parts) {
    const clean = part?.trim();
    if (!clean) continue;
    if (!result.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
      result.push(clean);
    }
  }
  return result;
}
