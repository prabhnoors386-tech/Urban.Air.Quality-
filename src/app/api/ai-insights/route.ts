import { NextRequest } from "next/server";
import {
  enforceRateLimit,
  jsonNoStore,
  parseJsonBody,
  validationErrorResponse,
} from "@/lib/apiHelpers";
import { aiInsightsRateLimiter } from "@/lib/rateLimit";
import { aiInsightsRequestSchema } from "@/lib/validation";
import { forwardCalculatedDataToGemini } from "@/services/geminiInsights";

export async function POST(request: NextRequest) {
  const limit = enforceRateLimit(
    aiInsightsRateLimiter,
    "ai-insights",
    request.headers
  );
  if (limit.response) return limit.response;

  const parsedBody = await parseJsonBody(request);
  if (parsedBody.errorResponse) return parsedBody.errorResponse;

  const parsed = aiInsightsRequestSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return validationErrorResponse(parsed.error);
  }

  const { calculatedData, apiKey, model } = parsed.data;
  if (!apiKey) {
    return jsonNoStore({ enabled: false }, 200);
  }

  try {
    const result = await forwardCalculatedDataToGemini({
      calculatedData,
      apiKey,
      model,
    });
    return jsonNoStore(result.body, result.statusCode, {
      "X-RateLimit-Remaining": String(limit.remaining),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "AI pass-through request failed.";
    return jsonNoStore({ enabled: true, error: message }, 502);
  }
}
