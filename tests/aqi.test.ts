import { describe, expect, it } from "vitest";
import {
  coUgToMg,
  computeCpcbNaqi,
  computeRollingAverage,
  computeRollingCpcbNaqi,
  computeSubIndex,
  findForecastWindows,
  getCpcbCategoryCode,
} from "@/lib/aqi";
import type { HourlyMetricPoint, HourlyPollutantRow } from "@/lib/types";

describe("CPCB NAQI Breakpoint & Rolling-Window Engine", () => {
  it("converts Open-Meteo CO ug/m3 to mg/m3 cleanly", () => {
    expect(coUgToMg(1500)).toBe(1.5);
    expect(coUgToMg(-10)).toBe(0);
    expect(coUgToMg(Number.NaN)).toBe(0);
  });

  it("interpolates CPCB sub-indices accurately across breakpoints", () => {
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
      pm2_5: idx < 12 ? 30 : 90, // 24h avg = 60 -> SI 100
      pm10: 50,
      nitrogen_dioxide: 40,
      sulphur_dioxide: 20,
      ozone: idx < 16 ? 20 : 168, // 8h avg = 168 -> SI 200
      carbon_monoxide: idx < 16 ? 500 : 2000, // 8h avg = 2.0 mg/m3 -> SI 100
    }));

    const rolling = computeRollingCpcbNaqi(rows, 23);
    expect(rolling.pollutants.pm2_5?.averagingWindowHours).toBe(24);
    expect(rolling.pollutants.pm2_5?.concentration).toBe(60);
    expect(rolling.pollutants.pm2_5?.subIndex).toBe(100);

    expect(rolling.pollutants.ozone?.averagingWindowHours).toBe(8);
    expect(rolling.pollutants.ozone?.concentration).toBe(168);
    expect(rolling.pollutants.ozone?.subIndex).toBe(200);

    expect(rolling.pollutants.carbon_monoxide?.averagingWindowHours).toBe(8);
    expect(rolling.pollutants.carbon_monoxide?.concentration).toBe(2);
    expect(rolling.pollutants.carbon_monoxide?.subIndex).toBe(100);

    expect(rolling.aqi).toBe(200);
    expect(rolling.categoryCode).toBe("MODERATE");
    expect(rolling.dominantPollutant).toBe("ozone");
  });

  it("handles partial nulls in rolling average and throws on all-null snapshots", () => {
    const { avg, count } = computeRollingAverage([10, null, 30, 50], 3, 4);
    expect(count).toBe(3);
    expect(avg).toBe(30);

    expect(getCpcbCategoryCode(40)).toBe("GOOD");
    expect(getCpcbCategoryCode(350)).toBe("VERY_POOR");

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

  it("identifies safestWindow and peakWindow from 24h hourly series", () => {
    const mkPoint = (hour: string, aqi: number, pm25: number): HourlyMetricPoint => ({
      time: `2026-11-29T${hour}:00`,
      aqi,
      categoryCode: getCpcbCategoryCode(aqi),
      dominantPollutant: "pm2_5",
      pm2_5: pm25,
      pm10: pm25 * 1.5,
      nitrogen_dioxide: 30,
      ozone: 40,
      carbon_monoxide: 900,
      sulphur_dioxide: 15,
      temperatureC: 22,
      relativeHumidityPct: 60,
      windSpeedKmh: 7,
      surfacePressureHpa: 995,
    });

    const hourly = [
      mkPoint("06", 190, 86),
      mkPoint("07", 230, 100),
      mkPoint("08", 260, 110),
      mkPoint("13", 95, 55),
      mkPoint("14", 85, 48),
      mkPoint("21", 210, 93),
    ];

    const { safestWindow, peakWindow } = findForecastWindows(hourly);
    expect(safestWindow.startIndex).toBe(3);
    expect(safestWindow.endIndex).toBe(4);
    expect(safestWindow.avgAqi).toBe(90);

    expect(peakWindow.startIndex).toBe(1);
    expect(peakWindow.endIndex).toBe(2);
    expect(peakWindow.avgAqi).toBe(245);
  });
});
