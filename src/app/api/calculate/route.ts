import { NextRequest, NextResponse } from "next/server";
import { findForecastWindows } from "@/lib/aqi";
import { calculateRateLimiter, getClientIp } from "@/lib/rateLimit";
import {
  computeWhatIfDeltas,
  estimatePeakOverlapFromForecast,
  predictPersonalRisk,
} from "@/lib/riskModel";
import type { CalculateApiResponse } from "@/lib/types";
import {
  buildRiskInputFromConditions,
  calculateRequestSchema,
} from "@/lib/validation";
import { fetchLiveAirAndWeather } from "@/services/openMeteo";

export async function POST(request: NextRequest) {
  const clientIp = getClientIp(request.headers);
  const rate = calculateRateLimiter.check(`calculate:${clientIp}`);

  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      {
        status: 429,
        headers: {
          "Retry-After": String(rate.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = calculateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { latitude, longitude, conditions } = parsed.data;

  try {
    const telemetry = await fetchLiveAirAndWeather(latitude, longitude);
    const { safestWindow, peakWindow } = findForecastWindows(
      telemetry.hourlySeries
    );

    const peakOverlap = estimatePeakOverlapFromForecast(
      telemetry.naqi.aqi,
      safestWindow,
      peakWindow,
      telemetry.hourlySeries
    );

    const riskInput = buildRiskInputFromConditions({
      pm25: telemetry.naqi.pollutants.pm2_5?.concentration ?? 0,
      pm10: telemetry.naqi.pollutants.pm10?.concentration ?? 0,
      no2: telemetry.naqi.pollutants.nitrogen_dioxide?.concentration ?? 0,
      peakSmogExposure: peakOverlap,
      conditions,
    });

    const mlPrediction = predictPersonalRisk(riskInput);
    const whatIfDeltas = computeWhatIfDeltas(riskInput);

    const response: CalculateApiResponse = {
      aqi: telemetry.naqi.aqi,
      categoryCode: telemetry.naqi.categoryCode,
      dominantPollutant: telemetry.naqi.dominantPollutant,
      pollutants: telemetry.naqi.pollutants,
      safestWindow,
      peakWindow,
      hourlySeries: telemetry.hourlySeries,
      weather: telemetry.weather,
      ml: {
        exposureScore: mlPrediction.exposureScore,
        riskLevelCode: mlPrediction.riskLevelCode,
        featureContributions: mlPrediction.featureContributions,
        whatIfDeltas,
        metrics: mlPrediction.metrics,
        baseInput: riskInput,
      },
    };

    return NextResponse.json(response, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-RateLimit-Remaining": String(rate.remaining),
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Upstream telemetry calculation failed.";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
