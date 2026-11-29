import { coUgToMg, computeRollingCpcbNaqi } from "@/lib/aqi";
import { telemetryCache } from "@/lib/cache";
import { DEFAULT_TIMEZONE } from "@/lib/indianDefaults";
import type {
  HourlyPollutantRow,
  HourlySeriesPoint,
  NaqiResult,
  WeatherMetrics,
} from "@/lib/types";
import { fetchJsonWithTimeout } from "@/services/http";

interface OpenMeteoAirResponse {
  current?: { time?: string };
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
  fetchedAtIso: string;
  cached: boolean;
}

function buildOpenMeteoUrls(latitude: number, longitude: number): {
  airUrl: string;
  weatherUrl: string;
} {
  const airUrl = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
  airUrl.searchParams.set("latitude", latitude.toFixed(5));
  airUrl.searchParams.set("longitude", longitude.toFixed(5));
  airUrl.searchParams.set("current", "pm2_5");
  airUrl.searchParams.set(
    "hourly",
    "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone"
  );
  airUrl.searchParams.set("past_days", "2");
  airUrl.searchParams.set("forecast_days", "2");
  airUrl.searchParams.set("timezone", DEFAULT_TIMEZONE);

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
  weatherUrl.searchParams.set("timezone", DEFAULT_TIMEZONE);

  return { airUrl: airUrl.toString(), weatherUrl: weatherUrl.toString() };
}

function buildHourlyRows(airJson: OpenMeteoAirResponse): HourlyPollutantRow[] {
  const times = airJson.hourly?.time ?? [];
  if (times.length === 0) {
    throw new Error("Open-Meteo Air Quality returned an empty hourly series.");
  }

  return times.map((timeIso, idx) => ({
    timeIso,
    pm2_5: airJson.hourly?.pm2_5?.[idx] ?? null,
    pm10: airJson.hourly?.pm10?.[idx] ?? null,
    nitrogen_dioxide: airJson.hourly?.nitrogen_dioxide?.[idx] ?? null,
    sulphur_dioxide: airJson.hourly?.sulphur_dioxide?.[idx] ?? null,
    ozone: airJson.hourly?.ozone?.[idx] ?? null,
    carbon_monoxide: airJson.hourly?.carbon_monoxide?.[idx] ?? null,
  }));
}

function roundOpt(val: number | null | undefined, digits: number = 1): number | null {
  return val !== null && val !== undefined && Number.isFinite(val)
    ? Number(val.toFixed(digits))
    : null;
}

export async function fetchLiveOpenMeteoTelemetry(
  latitude: number,
  longitude: number,
  bypassCache: boolean = false
): Promise<LiveOpenMeteoTelemetry> {
  const cacheKey = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  if (!bypassCache) {
    const cached = telemetryCache.get(cacheKey) as
      | LiveOpenMeteoTelemetry
      | undefined;
    if (cached) {
      return { ...cached, cached: true };
    }
  }

  const { airUrl, weatherUrl } = buildOpenMeteoUrls(latitude, longitude);
  const [airJson, weatherJson] = await Promise.all([
    fetchJsonWithTimeout<OpenMeteoAirResponse>(airUrl),
    fetchJsonWithTimeout<OpenMeteoWeatherResponse>(weatherUrl),
  ]);

  const allRows = buildHourlyRows(airJson);
  const currentPrefix = (airJson.current?.time ?? "").slice(0, 13);
  let startIdx = currentPrefix
    ? allRows.findIndex((row) => row.timeIso.slice(0, 13) >= currentPrefix)
    : -1;
  if (startIdx < 0) {
    startIdx = Math.max(0, Math.min(allRows.length - 1, 24));
  }

  const naqi = computeRollingCpcbNaqi(allRows, startIdx);
  const weatherTimeIdx = new Map<string, number>();
  (weatherJson.hourly?.time ?? []).forEach((t, idx) => weatherTimeIdx.set(t, idx));

  const endIdx = Math.min(allRows.length, startIdx + 24);
  const hourlySeries: HourlySeriesPoint[] = [];

  for (let i = startIdx; i < endIdx; i++) {
    const row = allRows[i];
    const hourNaqi = computeRollingCpcbNaqi(allRows, i);
    const wIdx = weatherTimeIdx.get(row.timeIso);

    hourlySeries.push({
      timeIso: row.timeIso,
      aqi: hourNaqi.aqi,
      categoryCode: hourNaqi.categoryCode,
      dominantPollutant: hourNaqi.dominantPollutant,
      pm2_5: roundOpt(row.pm2_5),
      pm10: roundOpt(row.pm10),
      nitrogen_dioxide: roundOpt(row.nitrogen_dioxide),
      sulphur_dioxide: roundOpt(row.sulphur_dioxide),
      ozone: roundOpt(row.ozone),
      carbon_monoxide_mg:
        row.carbon_monoxide !== null
          ? Number(coUgToMg(row.carbon_monoxide).toFixed(2))
          : null,
      temperatureC:
        wIdx !== undefined ? roundOpt(weatherJson.hourly?.temperature_2m?.[wIdx]) : null,
      relativeHumidityPct:
        wIdx !== undefined
          ? roundOpt(weatherJson.hourly?.relative_humidity_2m?.[wIdx])
          : null,
      windSpeedKmh:
        wIdx !== undefined ? roundOpt(weatherJson.hourly?.wind_speed_10m?.[wIdx]) : null,
      surfacePressureHpa:
        wIdx !== undefined
          ? roundOpt(weatherJson.hourly?.surface_pressure?.[wIdx])
          : null,
    });
  }

  if (hourlySeries.length === 0) {
    throw new Error("Open-Meteo returned no 24-hour forecast window.");
  }

  const currentW = weatherJson.current ?? {};
  const weather: WeatherMetrics = {
    temperatureC: roundOpt(currentW.temperature_2m ?? hourlySeries[0]?.temperatureC),
    relativeHumidityPct: roundOpt(
      currentW.relative_humidity_2m ?? hourlySeries[0]?.relativeHumidityPct
    ),
    windSpeedKmh: roundOpt(currentW.wind_speed_10m ?? hourlySeries[0]?.windSpeedKmh),
    surfacePressureHpa: roundOpt(
      currentW.surface_pressure ?? hourlySeries[0]?.surfacePressureHpa
    ),
  };

  const payload: LiveOpenMeteoTelemetry = {
    naqi,
    hourlySeries,
    weather,
    fetchedAtIso: new Date().toISOString(),
    cached: false,
  };

  telemetryCache.set(cacheKey, payload);
  return payload;
}
