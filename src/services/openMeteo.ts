import { coUgToMg, computeRollingCpcbNaqi } from "@/lib/aqi";
import { telemetryCache } from "@/lib/cache";
import type {
  HourlyPollutantRow,
  HourlySeriesPoint,
  NaqiResult,
  WeatherMetrics,
} from "@/lib/types";

const TIMEOUT_MS = 8000;

interface OpenMeteoAirResponse {
  current?: {
    time?: string;
    pm10?: number | null;
    pm2_5?: number | null;
    carbon_monoxide?: number | null;
    nitrogen_dioxide?: number | null;
    sulphur_dioxide?: number | null;
    ozone?: number | null;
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

export interface LiveOpenMeteoTelemetry {
  naqi: NaqiResult;
  hourlySeries: HourlySeriesPoint[];
  weather: WeatherMetrics;
}

export async function fetchLiveOpenMeteoTelemetry(
  latitude: number,
  longitude: number
): Promise<LiveOpenMeteoTelemetry> {
  const cacheKey = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const cached = telemetryCache.get(cacheKey) as
    | LiveOpenMeteoTelemetry
    | undefined;
  if (cached) {
    return cached;
  }

  const airUrl = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
  airUrl.searchParams.set("latitude", latitude.toFixed(5));
  airUrl.searchParams.set("longitude", longitude.toFixed(5));
  airUrl.searchParams.set(
    "current",
    "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone"
  );
  airUrl.searchParams.set(
    "hourly",
    "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone"
  );
  airUrl.searchParams.set("past_days", "2");
  airUrl.searchParams.set("forecast_days", "2");
  airUrl.searchParams.set("timezone", "Asia/Kolkata");

  const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
  weatherUrl.searchParams.set("latitude", latitude.toFixed(5));
  weatherUrl.searchParams.set("longitude", longitude.toFixed(5));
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
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    }),
    fetch(weatherUrl.toString(), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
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
    startIdx = allRows.findIndex(
      (row) => row.timeIso.slice(0, 13) >= currentHourPrefix
    );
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
  const hourlySeries: HourlySeriesPoint[] = [];

  for (let i = startIdx; i < endIdx; i++) {
    const row = allRows[i];
    const hourNaqi = computeRollingCpcbNaqi(allRows, i);
    const wIdx = weatherTimeToIndex.get(row.timeIso);

    hourlySeries.push({
      timeIso: row.timeIso,
      aqi: hourNaqi.aqi,
      categoryCode: hourNaqi.categoryCode,
      dominantPollutant: hourNaqi.dominantPollutant,
      pm2_5: row.pm2_5 !== null ? Number(row.pm2_5.toFixed(1)) : null,
      pm10: row.pm10 !== null ? Number(row.pm10.toFixed(1)) : null,
      nitrogen_dioxide:
        row.nitrogen_dioxide !== null
          ? Number(row.nitrogen_dioxide.toFixed(1))
          : null,
      sulphur_dioxide:
        row.sulphur_dioxide !== null
          ? Number(row.sulphur_dioxide.toFixed(1))
          : null,
      ozone: row.ozone !== null ? Number(row.ozone.toFixed(1)) : null,
      carbon_monoxide_mg:
        row.carbon_monoxide !== null
          ? Number(coUgToMg(row.carbon_monoxide).toFixed(2))
          : null,
      temperatureC:
        wIdx !== undefined
          ? (weatherJson.hourly?.temperature_2m?.[wIdx] ?? null)
          : null,
      relativeHumidityPct:
        wIdx !== undefined
          ? (weatherJson.hourly?.relative_humidity_2m?.[wIdx] ?? null)
          : null,
      windSpeedKmh:
        wIdx !== undefined
          ? (weatherJson.hourly?.wind_speed_10m?.[wIdx] ?? null)
          : null,
      surfacePressureHpa:
        wIdx !== undefined
          ? (weatherJson.hourly?.surface_pressure?.[wIdx] ?? null)
          : null,
    });
  }

  if (hourlySeries.length === 0) {
    throw new Error("Open-Meteo returned no 24-hour forecast window.");
  }

  const currentW = weatherJson.current ?? {};
  const weather: WeatherMetrics = {
    temperatureC: currentW.temperature_2m ?? hourlySeries[0]?.temperatureC ?? null,
    relativeHumidityPct:
      currentW.relative_humidity_2m ??
      hourlySeries[0]?.relativeHumidityPct ??
      null,
    windSpeedKmh: currentW.wind_speed_10m ?? hourlySeries[0]?.windSpeedKmh ?? null,
    surfacePressureHpa:
      currentW.surface_pressure ?? hourlySeries[0]?.surfacePressureHpa ?? null,
  };

  const payload: LiveOpenMeteoTelemetry = {
    naqi,
    hourlySeries,
    weather,
  };

  telemetryCache.set(cacheKey, payload);
  return payload;
}
