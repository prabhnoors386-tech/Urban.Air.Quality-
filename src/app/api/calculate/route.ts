import { NextRequest, NextResponse } from "next/server";
import { findSafestAndPeakWindows } from "@/lib/aqi";
import { calculateRateLimiter, getClientIp } from "@/lib/rateLimit";
import {
  computeWhatIfDeltas,
  estimatePeakOverlap,
  predictPersonalRisk,
  resolveRiskInputFromConditions,
} from "@/lib/riskModel";
import type { CalculateResponse } from "@/lib/types";
import { calculateRequestSchema } from "@/lib/validation";
import { fetchLiveOpenMeteoTelemetry } from "@/services/openMeteo";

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
    const telemetry = await fetchLiveOpenMeteoTelemetry(latitude, longitude);
    const { safestWindow, peakWindow } = findSafestAndPeakWindows(
      telemetry.hourlySeries
    );

    const peakSmogExposure = estimatePeakOverlap(
      telemetry.naqi.aqi,
      safestWindow,
      peakWindow,
      telemetry.hourlySeries
    );

    const riskInput = resolveRiskInputFromConditions({
      pm25: telemetry.naqi.subIndices.pm2_5?.rollingAvg ?? 0,
      pm10: telemetry.naqi.subIndices.pm10?.rollingAvg ?? 0,
      no2: telemetry.naqi.subIndices.nitrogen_dioxide?.rollingAvg ?? 0,
      peakSmogExposure,
      conditions,
    });

    const prediction = predictPersonalRisk(riskInput);
    const whatIfDeltas = computeWhatIfDeltas(riskInput);

    const payload: CalculateResponse = {
      aqi: telemetry.naqi.aqi,
      categoryCode: telemetry.naqi.categoryCode,
      dominantPollutant: telemetry.naqi.dominantPollutant,
      pollutants: telemetry.naqi.subIndices,
      safestWindow,
      peakWindow,
      hourlySeries: telemetry.hourlySeries,
      weather: telemetry.weather,
      ml: {
        exposureScore: prediction.exposureScore,
        riskLevelCode: prediction.riskLevelCode,
        featureContributions: prediction.featureContributions,
        whatIfDeltas,
        metrics: prediction.metrics,
      },
    };

    return NextResponse.json(payload, {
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
        : "Upstream telemetry fetch failed.";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
