import { NextRequest, NextResponse } from "next/server";
import { getClientIp, locationRateLimiter } from "@/lib/rateLimit";
import { locationQuerySchema } from "@/lib/validation";
import { resolveLocationAndCenter } from "@/services/locationService";

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request.headers);
  const rate = locationRateLimiter.check(`location:${clientIp}`);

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

  const parsed = locationQuerySchema.safeParse({
    lat: request.nextUrl.searchParams.get("lat") ?? "",
    lon: request.nextUrl.searchParams.get("lon") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const optionalOpenAqKey = request.headers.get("x-openaq-api-key") ?? undefined;

  try {
    const result = await resolveLocationAndCenter(
      parsed.data.lat,
      parsed.data.lon,
      optionalOpenAqKey
    );

    return NextResponse.json(result, {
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
        : "Upstream location service failed.";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
