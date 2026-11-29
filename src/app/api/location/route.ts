import { NextRequest, NextResponse } from "next/server";
import { getClientIp, locationRateLimiter } from "@/lib/rateLimit";
import { locationQuerySchema } from "@/lib/validation";
import {
  forwardGeocodePlace,
  resolveLocationAndNearestCenter,
} from "@/services/openMeteo";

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

  const q = request.nextUrl.searchParams.get("q")?.trim();
  const optionalOpenAqKey =
    request.headers.get("x-openaq-api-key")?.trim() ||
    process.env.OPENAQ_API_KEY?.trim() ||
    undefined;

  if (q) {
    try {
      const match = await forwardGeocodePlace(q);
      if (!match) {
        return NextResponse.json(
          { error: `No location matched "${q}".` },
          { status: 404, headers: { "Cache-Control": "no-store" } }
        );
      }
      const locationData = await resolveLocationAndNearestCenter(
        match.latitude,
        match.longitude,
        optionalOpenAqKey
      );
      return NextResponse.json(
        {
          ...locationData,
          coordinates: {
            latitude: match.latitude,
            longitude: match.longitude,
          },
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "X-RateLimit-Remaining": String(rate.remaining),
          },
        }
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Place lookup failed.";
      return NextResponse.json(
        { error: message },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const parsed = locationQuerySchema.safeParse({
    lat: request.nextUrl.searchParams.get("lat"),
    lon: request.nextUrl.searchParams.get("lon"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid coordinates.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const result = await resolveLocationAndNearestCenter(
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
      error instanceof Error ? error.message : "Location lookup failed.";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
