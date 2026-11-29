import { NextRequest } from "next/server";
import {
  enforceRateLimit,
  jsonNoStore,
  validationErrorResponse,
} from "@/lib/apiHelpers";
import { locationRateLimiter } from "@/lib/rateLimit";
import { geocodeQuerySchema } from "@/lib/validation";
import { searchLocations } from "@/services/geocodeService";

export async function GET(request: NextRequest) {
  const limit = enforceRateLimit(locationRateLimiter, "geocode", request.headers);
  if (limit.response) return limit.response;

  const parsed = geocodeQuerySchema.safeParse({
    q: request.nextUrl.searchParams.get("q") ?? "",
  });
  if (!parsed.success) {
    return validationErrorResponse(parsed.error);
  }

  try {
    const results = await searchLocations(parsed.data.q);
    return jsonNoStore(
      { results },
      200,
      { "X-RateLimit-Remaining": String(limit.remaining) }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Location geocoding failed.";
    return jsonNoStore({ error: message }, 502);
  }
}
