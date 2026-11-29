import { NextRequest } from "next/server";
import {
  enforceRateLimit,
  jsonNoStore,
  parseJsonBody,
  validationErrorResponse,
} from "@/lib/apiHelpers";
import { findSafestAndPeakWindows } from "@/lib/aqi";
import { calculateRateLimiter } from "@/lib/rateLimit";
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
  const limit = enforceRateLimit(
    calculateRateLimiter,
    "calculate",
    request.headers
  );
  if (limit.response) return limit.response;

  const parsedBody = await parseJsonBody(request);
  if (parsedBody.errorResponse) return parsedBody.errorResponse;

  const parsed = calculateRequestSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return validationErrorResponse(parsed.error);
  }

  const { latitude, longitude, bypassCache, conditions } = parsed.data;

  try {
    const telemetry = await fetchLiveOpenMeteoTelemetry(
      latitude,
      longitude,
      Boolean(bypassCache)
    );
    const { safestWindow, peakWindow } = findSafestAndPeakWindows(
      telemetry.hourlySeries
    );
    const peakOverlap = estimatePeakOverlap(
      telemetry.naqi.aqi,
      safestWindow,
      peakWindow,
      telemetry.hourlySeries
    );

    const riskInput = resolveRiskInputFromConditions({
      pm25: telemetry.naqi.subIndices.pm2_5?.rollingAvg ?? 0,
      pm10: telemetry.naqi.subIndices.pm10?.rollingAvg ?? 0,
      no2: telemetry.naqi.subIndices.nitrogen_dioxide?.rollingAvg ?? 0,
      peakSmogExposure: peakOverlap,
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
      fetchedAtIso: telemetry.fetchedAtIso,
      cached: telemetry.cached,
      ml: {
        exposureScore: prediction.exposureScore,
        riskLevelCode: prediction.riskLevelCode,
        featureContributions: prediction.featureContributions,
        whatIfDeltas,
        metrics: prediction.metrics,
      },
    };

    return jsonNoStore(payload, 200, {
      "X-RateLimit-Remaining": String(limit.remaining),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Telemetry fetch failed.";
    return jsonNoStore({ error: message }, 502);
  }
}
