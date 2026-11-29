import { NextRequest, NextResponse } from "next/server";
import type { ZodError } from "zod";
import { getClientIp, type InMemoryRateLimiter } from "@/lib/rateLimit";

export function jsonNoStore(
  body: unknown,
  status: number = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function enforceRateLimit(
  limiter: InMemoryRateLimiter,
  keyPrefix: string,
  headers: Headers
): { response?: NextResponse; remaining: number } {
  const clientIp = getClientIp(headers);
  const result = limiter.check(`${keyPrefix}:${clientIp}`);
  if (!result.allowed) {
    return {
      remaining: 0,
      response: jsonNoStore(
        { error: "Rate limit exceeded. Please retry shortly." },
        429,
        { "Retry-After": String(result.retryAfterSeconds) }
      ),
    };
  }
  return { remaining: result.remaining };
}

export async function parseJsonBody(
  request: NextRequest
): Promise<{ data?: unknown; errorResponse?: NextResponse }> {
  try {
    const data: unknown = await request.json();
    return { data };
  } catch {
    return {
      errorResponse: jsonNoStore({ error: "Invalid JSON payload." }, 400),
    };
  }
}

export function validationErrorResponse(error: ZodError): NextResponse {
  return jsonNoStore(
    {
      error: "Validation failed.",
      details: error.issues.map((issue) => issue.message),
    },
    400
  );
}
