import { describe, expect, it } from "vitest";
import {
  coUgToMg,
  computeCpcbNaqi,
  computeRollingAverage,
  computeRollingCpcbNaqi,
  computeSubIndex,
  findSafestAndPeakWindows,
  getCpcbCategoryCode,
} from "@/lib/aqi";
import type { HourlyPollutantRow, HourlySeriesPoint } from "@/lib/types";

describe("CPCB NAQI Breakpoints & Rolling Averaging", () => {
  it("converts Open-Meteo CO from ug/m3 to mg/m3 safely", () => {
    expect(coUgToMg(1500)).toBe(1.5);
    expect(coUgToMg(-20)).toBe(0);
    expect(coUgToMg(Number.NaN)).toBe(0);
  });

  it("computes exact CPCB linear interpolation at official breakpoints", () => {
    expect(computeSubIndex("pm2_5", 0)).toBe(0);
    expect(computeSubIndex("pm2_5", 30)).toBe(50);
    expect(computeSubIndex("pm2_5", 60)).toBe(100);
    expect(computeSubIndex("pm2_5", 90)).toBe(200);
    expect(computeSubIndex("pm2_5", 120)).toBe(300);
    expect(computeSubIndex("pm2_5", 250)).toBe(400);
    expect(computeSubIndex("pm2_5", 500)).toBe(500);
    expect(computeSubIndex("carbon_monoxide", 2.0)).toBe(100);
  });

  it("applies 24h rolling averages for PM2.5/PM10/NO2/SO2 and 8h rolling averages for O3/CO", () => {
    const rows: HourlyPollutantRow[] = Array.from({ length: 24 }, (_, idx) => ({
      timeIso: `2026-11-29T${String(idx).padStart(2, "0")}:00`,
      pm2_5: idx < 12 ? 30 : 90,
      pm10: 50,
      nitrogen_dioxide: 40,
      sulphur_dioxide: 20,
      ozone: idx < 16 ? 20 : 168,
      carbon_monoxide: idx < 16 ? 500 : 2000,
    }));

    const rolling = computeRollingCpcbNaqi(rows, 23);
    expect(rolling.subIndices.pm2_5?.averagingHours).toBe(24);
    expect(rolling.subIndices.pm2_5?.rollingAvg).toBe(60);
    expect(rolling.subIndices.pm2_5?.subIndex).toBe(100);

    expect(rolling.subIndices.ozone?.averagingHours).toBe(8);
    expect(rolling.subIndices.ozone?.rollingAvg).toBe(168);
    expect(rolling.subIndices.ozone?.subIndex).toBe(200);

    expect(rolling.subIndices.carbon_monoxide?.averagingHours).toBe(8);
    expect(rolling.subIndices.carbon_monoxide?.rollingAvg).toBe(2);
    expect(rolling.subIndices.carbon_monoxide?.subIndex).toBe(100);

    expect(rolling.aqi).toBe(200);
    expect(rolling.dominantPollutant).toBe("ozone");
    expect(rolling.categoryCode).toBe("MODERATE");
  });

  it("maps NAQI scores to official CPCB category codes", () => {
    expect(getCpcbCategoryCode(32)).toBe("GOOD");
    expect(getCpcbCategoryCode(88)).toBe("SATISFACTORY");
    expect(getCpcbCategoryCode(156)).toBe("MODERATE");
    expect(getCpcbCategoryCode(245)).toBe("POOR");
    expect(getCpcbCategoryCode(355)).toBe("VERY_POOR");
    expect(getCpcbCategoryCode(440)).toBe("SEVERE");
  });

  it("handles partial nulls in rolling average and throws on all-null snapshot", () => {
    const { avg, count } = computeRollingAverage([10, null, 30, 50], 3, 4);
    expect(count).toBe(3);
    expect(avg).toBe(30);

    expect(() =>
      computeCpcbNaqi({
        pm2_5: null,
        pm10: null,
        nitrogen_dioxide: null,
        ozone: null,
        sulphur_dioxide: null,
        carbon_monoxide: null,
      })
    ).toThrow();
  });

  it("finds numeric safestWindow and peakWindow from 24h hourlySeries", () => {
    const mk = (hour: string, aqi: number, pm25: number): HourlySeriesPoint => ({
      timeIso: `2026-11-29T${hour}:00`,
      aqi,
      categoryCode: getCpcbCategoryCode(aqi),
      dominantPollutant: "pm2_5",
      pm2_5: pm25,
      pm10: pm25 * 1.5,
      nitrogen_dioxide: 30,
      sulphur_dioxide: 12,
      ozone: 40,
      carbon_monoxide_mg: 0.8,
      temperatureC: 20,
      relativeHumidityPct: 60,
      windSpeedKmh: 7,
      surfacePressureHpa: 1012,
    });

    const series = [
      mk("06", 190, 86),
      mk("07", 230, 100),
      mk("08", 260, 110),
      mk("13", 95, 55),
      mk("14", 85, 48),
      mk("21", 210, 93),
    ];

    const { safestWindow, peakWindow } = findSafestAndPeakWindows(series);
    expect(safestWindow.startIndex).toBe(3);
    expect(safestWindow.endIndex).toBe(4);
    expect(safestWindow.avgAqi).toBe(90);

    expect(peakWindow.startIndex).toBe(1);
    expect(peakWindow.endIndex).toBe(2);
    expect(peakWindow.avgAqi).toBe(245);
  });
});
