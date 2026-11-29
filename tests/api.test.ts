import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getLocation } from "@/app/api/location/route";
import { POST as postCalculate } from "@/app/api/calculate/route";
import { POST as postAiInsights } from "@/app/api/ai-insights/route";
import { nominatimCache, openAqCache, telemetryCache } from "@/lib/cache";

describe("Backend API Route Integration (Node)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    nominatimCache.clear();
    openAqCache.clear();
    telemetryCache.clear();
  });

  it("GET /api/location resolves Nominatim place and OpenAQ nearestCenter in parallel", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("nominatim.openstreetmap.org")) {
        return new Response(
          JSON.stringify({
            type: "village",
            category: "place",
            address: {
              village: "Mandiala",
              state_district: "Amritsar",
              state: "Punjab",
              country: "India",
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.openaq.org/v3/locations")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 101,
                name: "Golden Temple Station",
                distance: 11250,
                coordinates: { latitude: 31.62, longitude: 74.876 },
                provider: { name: "CPCB" },
              },
            ],
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const req = new NextRequest(
      "http://localhost:3000/api/location?lat=31.5495&lon=74.8468"
    );
    const res = await getLocation(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(json.resolvedPlace).toEqual({
      locality: "Mandiala",
      district: "Amritsar",
      state: "Punjab",
      country: "India",
      areaType: "village",
    });
    expect(json.nearestCenter).toEqual({
      name: "Golden Temple Station",
      distanceKm: 11.25,
      latitude: 31.62,
      longitude: 74.876,
      provider: "CPCB",
    });
  });

  it("GET /api/location returns nearestCenter: null when OpenAQ v3 returns 401", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("nominatim.openstreetmap.org")) {
        return new Response(
          JSON.stringify({
            type: "university",
            category: "amenity",
            address: {
              university: "IIT Delhi",
              state_district: "South Delhi",
              state: "Delhi",
              country: "India",
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ message: "Unauthorized" }), {
        status: 401,
      });
    });

    const req = new NextRequest(
      "http://localhost:3000/api/location?lat=28.5450&lon=77.1892"
    );
    const res = await getLocation(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.resolvedPlace.areaType).toBe("campus");
    expect(json.nearestCenter).toBeNull();
  });

  it("POST /api/calculate fetches Open-Meteo AQI & Weather and returns pure structured numbers", async () => {
    const times = Array.from({ length: 48 }, (_, i) => {
      const day = i < 24 ? "2026-11-28" : "2026-11-29";
      const hr = String(i % 24).padStart(2, "0");
      return `${day}T${hr}:00`;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("air-quality-api.open-meteo.com")) {
        return new Response(
          JSON.stringify({
            current: { time: "2026-11-29T00:00" },
            hourly: {
              time: times,
              pm2_5: times.map((_, idx) => (idx < 24 ? 60 : 90)),
              pm10: times.map(() => 100),
              nitrogen_dioxide: times.map(() => 40),
              sulphur_dioxide: times.map(() => 20),
              ozone: times.map(() => 50),
              carbon_monoxide: times.map(() => 1000),
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("api.open-meteo.com/v1/forecast")) {
        return new Response(
          JSON.stringify({
            current: {
              time: "2026-11-29T00:00",
              temperature_2m: 20.5,
              relative_humidity_2m: 64,
              wind_speed_10m: 5.2,
              surface_pressure: 996.4,
            },
            hourly: {
              time: times,
              temperature_2m: times.map(() => 20.5),
              relative_humidity_2m: times.map(() => 64),
              wind_speed_10m: times.map(() => 5.2),
              surface_pressure: times.map(() => 996.4),
            },
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const req = new NextRequest("http://localhost:3000/api/calculate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        latitude: 28.6139,
        longitude: 77.209,
        conditions: { outdoorHours: 2.0, hasN95: false, hasPurifier: false },
      }),
    });

    const res = await postCalculate(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(typeof json.aqi).toBe("number");
    expect(json.dominantPollutant).toBe("pm2_5");
    expect(json.hourlySeries).toHaveLength(24);
    expect(json.weather).toEqual({
      temperatureC: 20.5,
      relativeHumidityPct: 64,
      windSpeedKmh: 5.2,
      surfacePressureHpa: 996.4,
    });
    expect(typeof json.ml.exposureScore).toBe("number");
    expect(json.ml.featureContributions.length).toBe(7);
    expect(json.ml.whatIfDeltas.wearN95.deltaPoints).toBeLessThan(0);
    expect(json.advisor).toBeUndefined();
  });

  it("POST /api/calculate returns 502 without fabricating mock numbers when Open-Meteo fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("upstream error", { status: 503 })
    );

    const req = new NextRequest("http://localhost:3000/api/calculate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ latitude: 28.6139, longitude: 77.209 }),
    });

    const res = await postCalculate(req);
    expect(res.status).toBe(502);
  });

  it("POST /api/ai-insights returns { enabled: false } without apiKey and forwards when provided", async () => {
    const noKeyReq = new NextRequest("http://localhost:3000/api/ai-insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        calculatedData: { aqi: 185, categoryCode: "MODERATE" },
      }),
    });
    const noKeyRes = await postAiInsights(noKeyReq);
    expect(noKeyRes.status).toBe(200);
    expect(await noKeyRes.json()).toEqual({ enabled: false });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: "Moderate CPCB NAQI 185 interpretation." }] } },
          ],
        }),
        { status: 200 }
      )
    );

    const withKeyReq = new NextRequest("http://localhost:3000/api/ai-insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        calculatedData: { aqi: 185, categoryCode: "MODERATE" },
        apiKey: "client-provided-key-only",
        model: "gemini-2.5-flash",
      }),
    });
    const withKeyRes = await postAiInsights(withKeyReq);
    const withKeyJson = await withKeyRes.json();

    expect(withKeyRes.status).toBe(200);
    expect(withKeyJson).toEqual({
      enabled: true,
      model: "gemini-2.5-flash",
      insights: "Moderate CPCB NAQI 185 interpretation.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
