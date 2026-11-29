import type {
  CategoryCode,
  HourlyMetricPoint,
  HourlyPollutantRow,
  NaqiResult,
  PollutantKey,
  PollutantMetric,
  PollutantSnapshot,
  WindowSummary,
} from "@/lib/types";

interface Breakpoint {
  bpLo: number;
  bpHi: number;
  iLo: number;
  iHi: number;
}

export const POLLUTANT_AVERAGING_HOURS: Record<PollutantKey, 24 | 8> = {
  pm2_5: 24,
  pm10: 24,
  nitrogen_dioxide: 24,
  sulphur_dioxide: 24,
  ozone: 8,
  carbon_monoxide: 8,
};

const POLLUTANT_UNIT: Record<PollutantKey, "ug/m3" | "mg/m3"> = {
  pm2_5: "ug/m3",
  pm10: "ug/m3",
  nitrogen_dioxide: "ug/m3",
  sulphur_dioxide: "ug/m3",
  ozone: "ug/m3",
  carbon_monoxide: "mg/m3",
};

// Official Indian CPCB National Air Quality Index (NAQI) breakpoints
const CPCB_BREAKPOINTS: Record<PollutantKey, Breakpoint[]> = {
  pm2_5: [
    { bpLo: 0, bpHi: 30, iLo: 0, iHi: 50 },
    { bpLo: 30, bpHi: 60, iLo: 51, iHi: 100 },
    { bpLo: 60, bpHi: 90, iLo: 101, iHi: 200 },
    { bpLo: 90, bpHi: 120, iLo: 201, iHi: 300 },
    { bpLo: 120, bpHi: 250, iLo: 301, iHi: 400 },
    { bpLo: 250, bpHi: 380, iLo: 401, iHi: 500 },
  ],
  pm10: [
    { bpLo: 0, bpHi: 50, iLo: 0, iHi: 50 },
    { bpLo: 50, bpHi: 100, iLo: 51, iHi: 100 },
    { bpLo: 100, bpHi: 250, iLo: 101, iHi: 200 },
    { bpLo: 250, bpHi: 350, iLo: 201, iHi: 300 },
    { bpLo: 350, bpHi: 430, iLo: 301, iHi: 400 },
    { bpLo: 430, bpHi: 600, iLo: 401, iHi: 500 },
  ],
  nitrogen_dioxide: [
    { bpLo: 0, bpHi: 40, iLo: 0, iHi: 50 },
    { bpLo: 40, bpHi: 80, iLo: 51, iHi: 100 },
    { bpLo: 80, bpHi: 180, iLo: 101, iHi: 200 },
    { bpLo: 180, bpHi: 280, iLo: 201, iHi: 300 },
    { bpLo: 280, bpHi: 400, iLo: 301, iHi: 400 },
    { bpLo: 400, bpHi: 600, iLo: 401, iHi: 500 },
  ],
  ozone: [
    { bpLo: 0, bpHi: 50, iLo: 0, iHi: 50 },
    { bpLo: 50, bpHi: 100, iLo: 51, iHi: 100 },
    { bpLo: 100, bpHi: 168, iLo: 101, iHi: 200 },
    { bpLo: 168, bpHi: 208, iLo: 201, iHi: 300 },
    { bpLo: 208, bpHi: 748, iLo: 301, iHi: 400 },
    { bpLo: 748, bpHi: 1000, iLo: 401, iHi: 500 },
  ],
  carbon_monoxide: [
    { bpLo: 0, bpHi: 1.0, iLo: 0, iHi: 50 },
    { bpLo: 1.0, bpHi: 2.0, iLo: 51, iHi: 100 },
    { bpLo: 2.0, bpHi: 10.0, iLo: 101, iHi: 200 },
    { bpLo: 10.0, bpHi: 17.0, iLo: 201, iHi: 300 },
    { bpLo: 17.0, bpHi: 34.0, iLo: 301, iHi: 400 },
    { bpLo: 34.0, bpHi: 50.0, iLo: 401, iHi: 500 },
  ],
  sulphur_dioxide: [
    { bpLo: 0, bpHi: 40, iLo: 0, iHi: 50 },
    { bpLo: 40, bpHi: 80, iLo: 51, iHi: 100 },
    { bpLo: 80, bpHi: 380, iLo: 101, iHi: 200 },
    { bpLo: 380, bpHi: 800, iLo: 201, iHi: 300 },
    { bpLo: 800, bpHi: 1600, iLo: 301, iHi: 400 },
    { bpLo: 1600, bpHi: 2100, iLo: 401, iHi: 500 },
  ],
};

export function coUgToMg(ugPerM3: number): number {
  if (!Number.isFinite(ugPerM3) || ugPerM3 < 0) return 0;
  return ugPerM3 / 1000;
}

export function computeSubIndex(pollutant: PollutantKey, concentration: number): number {
  if (!Number.isFinite(concentration) || concentration <= 0) {
    return 0;
  }

  const table = CPCB_BREAKPOINTS[pollutant];
  const last = table[table.length - 1];
  if (concentration >= last.bpHi) {
    return 500;
  }

  for (const bp of table) {
    if (concentration <= bp.bpHi) {
      const ratio = (concentration - bp.bpLo) / (bp.bpHi - bp.bpLo);
      const val = bp.iLo + ratio * (bp.iHi - bp.iLo);
      return Math.min(500, Math.max(0, Math.round(val)));
    }
  }

  return 500;
}

export function getCpcbCategoryCode(aqi: number): CategoryCode {
  const clamped = Math.min(500, Math.max(0, Math.round(aqi)));
  if (clamped <= 50) return "GOOD";
  if (clamped <= 100) return "SATISFACTORY";
  if (clamped <= 200) return "MODERATE";
  if (clamped <= 300) return "POOR";
  if (clamped <= 400) return "VERY_POOR";
  return "SEVERE";
}

export function computeRollingAverage(
  series: Array<number | null | undefined>,
  endIndex: number,
  windowHours: number
): { avg: number | null; count: number } {
  if (endIndex < 0 || endIndex >= series.length || windowHours <= 0) {
    return { avg: null, count: 0 };
  }

  const start = Math.max(0, endIndex - windowHours + 1);
  let sum = 0;
  let count = 0;

  for (let i = start; i <= endIndex; i++) {
    const val = series[i];
    if (val !== null && val !== undefined && Number.isFinite(val) && val >= 0) {
      sum += val;
      count += 1;
    }
  }

  if (count === 0) {
    return { avg: null, count: 0 };
  }

  return { avg: sum / count, count };
}

export function computeRollingCpcbNaqi(
  hourlyRows: HourlyPollutantRow[],
  targetIndex: number
): NaqiResult {
  if (targetIndex < 0 || targetIndex >= hourlyRows.length) {
    throw new Error("Target hour index out of bounds for CPCB NAQI calculation.");
  }

  const keys: PollutantKey[] = [
    "pm2_5",
    "pm10",
    "nitrogen_dioxide",
    "ozone",
    "carbon_monoxide",
    "sulphur_dioxide",
  ];

  const pollutants: Record<PollutantKey, PollutantMetric | null> = {
    pm2_5: null,
    pm10: null,
    nitrogen_dioxide: null,
    sulphur_dioxide: null,
    ozone: null,
    carbon_monoxide: null,
  };

  const targetRow = hourlyRows[targetIndex];
  let dominantPollutant: PollutantKey | null = null;
  let maxSubIndex = -1;

  for (const key of keys) {
    const windowHours = POLLUTANT_AVERAGING_HOURS[key];
    const series = hourlyRows.map((row) => {
      const raw = row[key];
      if (raw === null || raw === undefined || !Number.isFinite(raw)) {
        return null;
      }
      return key === "carbon_monoxide" ? coUgToMg(raw) : Math.max(0, raw);
    });

    const { avg, count } = computeRollingAverage(series, targetIndex, windowHours);
    if (avg === null || count === 0) {
      continue;
    }

    const rawInstant = targetRow[key];
    const instantaneous =
      rawInstant !== null && rawInstant !== undefined && Number.isFinite(rawInstant)
        ? Number(
            (key === "carbon_monoxide"
              ? coUgToMg(rawInstant)
              : Math.max(0, rawInstant)
            ).toFixed(key === "carbon_monoxide" ? 2 : 1)
          )
        : null;

    const subIndex = computeSubIndex(key, avg);
    pollutants[key] = {
      concentration: Number(avg.toFixed(key === "carbon_monoxide" ? 2 : 1)),
      instantaneous,
      unit: POLLUTANT_UNIT[key],
      averagingWindowHours: windowHours,
      sampleHours: count,
      subIndex,
    };

    if (subIndex > maxSubIndex) {
      maxSubIndex = subIndex;
      dominantPollutant = key;
    }
  }

  if (dominantPollutant === null || maxSubIndex < 0) {
    throw new Error(
      "At least one valid pollutant concentration is required to compute CPCB NAQI."
    );
  }

  return {
    aqi: maxSubIndex,
    categoryCode: getCpcbCategoryCode(maxSubIndex),
    dominantPollutant,
    pollutants,
  };
}

export function computeCpcbNaqi(snapshot: PollutantSnapshot): NaqiResult {
  return computeRollingCpcbNaqi(
    [{ timeIso: new Date().toISOString(), ...snapshot }],
    0
  );
}

function addHoursToIso(isoStr: string, addHours: number): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(isoStr);
  if (!match) return isoStr;
  const dt = new Date(`${match[1]}T${match[2]}:${match[3]}:00+05:30`);
  if (Number.isNaN(dt.getTime())) return isoStr;
  dt.setHours(dt.getHours() + addHours);
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(dt)
    .replace(" ", "T");
  return parts;
}

export function findForecastWindows(hourly: HourlyMetricPoint[]): {
  safestWindow: WindowSummary;
  peakWindow: WindowSummary;
} {
  if (hourly.length === 0) {
    throw new Error("Cannot compute forecast windows from an empty hourly series.");
  }

  if (hourly.length === 1) {
    const only = hourly[0];
    const win: WindowSummary = {
      startTime: only.time,
      endTime: addHoursToIso(only.time, 1),
      avgAqi: only.aqi,
      avgPm25: Number((only.pm2_5 ?? 0).toFixed(1)),
      startIndex: 0,
      endIndex: 0,
    };
    return { safestWindow: win, peakWindow: win };
  }

  let bestIdx = 0;
  let bestAvg = Infinity;
  let worstIdx = 0;
  let worstAvg = -Infinity;

  for (let i = 0; i < hourly.length - 1; i++) {
    const avgAqi = (hourly[i].aqi + hourly[i + 1].aqi) / 2;
    const avgPm = ((hourly[i].pm2_5 ?? 0) + (hourly[i + 1].pm2_5 ?? 0)) / 2;

    if (
      avgAqi < bestAvg ||
      (avgAqi === bestAvg &&
        avgPm <
          ((hourly[bestIdx].pm2_5 ?? 0) + (hourly[bestIdx + 1].pm2_5 ?? 0)) / 2)
    ) {
      bestAvg = avgAqi;
      bestIdx = i;
    }

    if (
      avgAqi > worstAvg ||
      (avgAqi === worstAvg &&
        avgPm >
          ((hourly[worstIdx].pm2_5 ?? 0) + (hourly[worstIdx + 1].pm2_5 ?? 0)) / 2)
    ) {
      worstAvg = avgAqi;
      worstIdx = i;
    }
  }

  return {
    safestWindow: {
      startTime: hourly[bestIdx].time,
      endTime: addHoursToIso(hourly[bestIdx + 1].time, 1),
      avgAqi: Math.round(bestAvg),
      avgPm25: Number(
        (((hourly[bestIdx].pm2_5 ?? 0) + (hourly[bestIdx + 1].pm2_5 ?? 0)) / 2).toFixed(1)
      ),
      startIndex: bestIdx,
      endIndex: bestIdx + 1,
    },
    peakWindow: {
      startTime: hourly[worstIdx].time,
      endTime: addHoursToIso(hourly[worstIdx + 1].time, 1),
      avgAqi: Math.round(worstAvg),
      avgPm25: Number(
        (((hourly[worstIdx].pm2_5 ?? 0) + (hourly[worstIdx + 1].pm2_5 ?? 0)) / 2).toFixed(1)
      ),
      startIndex: worstIdx,
      endIndex: worstIdx + 1,
    },
  };
}
