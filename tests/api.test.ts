import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getLocation } from "@/app/api/location/route";
import { POST as postCalculate } from "@/app/api/calculate/route";
import { POST as postAiInsights } from "@/app/api/ai-insights/route";
import { locationCache, telemetryCache } from "@/lib/cache";
import {
  aiInsightsRateLimiter,
  calculateRateLimiter,
  locationRateLimiter,
} from "@/lib/rateLimit";

describe("Backend API Endpoints (/api/location, /api/calculate, /api/ai-insights)", () => {
  beforeEach(() => {
    locationCache.clear();
    telemetryCache.clear();
    locationRateLimiter.reset();
    calculateRateLimiter.reset();
    aiInsightsRateLimiter.reset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("validates GET /api/location coordinates with Zod and resolves Nominatim + OpenAQ v3 in parallel", async () => {
    const badReq = new NextRequest("http://localhost:3000/api/location?lat=&lon=77");
    const badRes = await getLocation(badReq);
    expect(badRes.status).toBe(400);

    const rangeReq = new NextRequest("http://localhost:3000/api/location?lat=95&lon=77");
    const rangeRes = await getLocation(rangeReq);
    expect(rangeRes.status).toBe(400);

    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("nominatim.openstreetmap.org")) {
        return new Response(
          JSON.stringify({
            name: "Mandiala",
            type: "village",
            category: "place",
            address: {
              village: "Mandiala",
              state_district: "Amritsar",
              state: "Punjab",
              country: "India",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("api.openaq.org/v3/locations")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 101,
                name: "Golden Temple CPCB",
                distance: 11400,
                coordinates: { latitude: 31.62, longitude: 74.87 },
                provider: { name: "CPCB" },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    vi.stubGlobal("fetch", fetchMock);

    const okReq = new NextRequest(
      "http://localhost:3000/api/location?lat=31.5495&lon=74.8468"
    );
    const okRes = await getLocation(okReq);
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json).toEqual({
      resolvedPlace: {
        locality: "Mandiala",
        district: "Amritsar",
        state: "Punjab",
        country: "India",
        areaType: "village",
      },
      nearestCenter: {
        name: "Golden Temple CPCB",
        distanceKm: 11.4,
        latitude: 31.62,
        longitude: 74.87,
        provider: "CPCB",
      },
    });

    // Cached on second request
    await getLocation(okReq);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns nearestCenter: null when OpenAQ v3 returns 401 without a key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("nominatim.openstreetmap.org")) {
          return new Response(
            JSON.stringify({
              name: "IIT Delhi",
              type: "university",
              category: "amenity",
              address: {
                amenity: "Indian Institute of Technology Delhi",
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
      })
    );

    const req = new NextRequest(
      "http://localhost:3000/api/location?lat=28.545&lon=77.189"
    );
    const res = await getLocation(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.resolvedPlace.areaType).toBe("campus");
    expect(json.nearestCenter).toBeNull();
  });

  it("computes pure numeric telemetry & ML output in POST /api/calculate and never fabricates on error", async () => {
    const hours = Array.from({ length: 48 }, (_, i) => {
      const day = i < 24 ? "2026-11-28" : "2026-11-29";
      const hh = String(i % 24).padStart(2, "0");
      return `${day}T${hh}:00`;
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("air-quality-api.open-meteo.com")) {
          return new Response(
            JSON.stringify({
              current: { time: "2026-11-29T00:00", pm2_5: 90 },
              hourly: {
                time: hours,
                pm2_5: hours.map((_, i) => 60 + (i % 6) * 10),
                pm10: hours.map(() => 120),
                nitrogen_dioxide: hours.map(() => 45),
                sulphur_dioxide: hours.map(() => 18),
                ozone: hours.map(() => 55),
                carbon_monoxide: hours.map(() => 1200),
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
                temperature_2m: 19.4,
                relative_humidity_2m: 64,
                wind_speed_10m: 5.2,
                surface_pressure: 1011.8,
              },
              hourly: {
                time: hours,
                temperature_2m: hours.map(() => 19.4),
                relative_humidity_2m: hours.map(() => 64),
                wind_speed_10m: hours.map(() => 5.2),
                surface_pressure: hours.map(() => 1011.8),
              },
            }),
            { status: 200 }
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      })
    );

    const req = new NextRequest("http://localhost:3000/api/calculate", {
      method: "POST",
      body: JSON.stringify({
        latitude: 28.6289,
        longitude: 77.2405,
        conditions: {
          mode: "two_wheeler",
          outdoorHours: 2.5,
          hasN95: false,
          hasPurifier: false,
        },
      }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await postCalculate(req);
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(typeof data.aqi).toBe("number");
    expect(data.dominantPollutant).toBe("pm2_5");
    expect(data.pollutants.pm2_5.averagingHours).toBe(24);
    expect(data.pollutants.ozone.averagingHours).toBe(8);
    expect(data.hourlySeries).toHaveLength(24);
    expect(data.weather.surfacePressureHpa).toBe(1011.8);
    expect(typeof data.ml.exposureScore).toBe("number");
    expect(data.ml.whatIfDeltas.wearN95.deltaPoints).toBeGreaterThan(0);

    // Clear cache and simulate upstream failure -> must return 502 with zero mock numbers
    telemetryCache.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Upstream Error", { status: 503 }))
    );

    const failRes = await postCalculate(
      new NextRequest("http://localhost:3000/api/calculate", {
        method: "POST",
        body: JSON.stringify({ latitude: 28.6289, longitude: 77.2405 }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(failRes.status).toBe(502);
    const failJson = await failRes.json();
    expect(failJson.aqi).toBeUndefined();
  });

  it("handles optional client-key pass-through in POST /api/ai-insights without storing keys", async () => {
    const noKeyRes = await postAiInsights(
      new NextRequest("http://localhost:3000/api/ai-insights", {
        method: "POST",
        body: JSON.stringify({ calculatedData: { aqi: 180 } }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(noKeyRes.status).toBe(200);
    expect(await noKeyRes.json()).toEqual({ enabled: false });

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: "AQI 180 is MODERATE." }] } },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const withKeyRes = await postAiInsights(
      new NextRequest("http://localhost:3000/api/ai-insights", {
        method: "POST",
        body: JSON.stringify({
          calculatedData: { aqi: 180 },
          apiKey: "client-supplied-test-key",
          model: "gemini-2.5-flash",
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(withKeyRes.status).toBe(200);
    const body = await withKeyRes.json();
    expect(body.enabled).toBe(true);
    expect(body.response).toBe("AQI 180 is MODERATE.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
