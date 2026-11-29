import { NextRequest } from "next/server";
import {
  enforceRateLimit,
  jsonNoStore,
  validationErrorResponse,
} from "@/lib/apiHelpers";
import { locationRateLimiter } from "@/lib/rateLimit";
import { locationQuerySchema } from "@/lib/validation";
import { resolveLocationAndCenter } from "@/services/locationService";

export async function GET(request: NextRequest) {
  const limit = enforceRateLimit(locationRateLimiter, "location", request.headers);
  if (limit.response) return limit.response;

  const parsed = locationQuerySchema.safeParse({
    lat: request.nextUrl.searchParams.get("lat") ?? "",
    lon: request.nextUrl.searchParams.get("lon") ?? "",
  });
  if (!parsed.success) {
    return validationErrorResponse(parsed.error);
  }

  const optionalOpenAqKey = request.headers.get("x-openaq-api-key") ?? undefined;

  try {
    const payload = await resolveLocationAndCenter(
      parsed.data.lat,
      parsed.data.lon,
      optionalOpenAqKey
    );
    return jsonNoStore(payload, 200, {
      "X-RateLimit-Remaining": String(limit.remaining),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Location lookup failed.";
    return jsonNoStore({ error: message }, 502);
  }
}
