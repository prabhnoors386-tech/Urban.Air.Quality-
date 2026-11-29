import { NextRequest, NextResponse } from "next/server";
import { aiInsightsRateLimiter, getClientIp } from "@/lib/rateLimit";
import { aiInsightsRequestSchema } from "@/lib/validation";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const TIMEOUT_MS = 12000;

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
    code?: number;
  };
}

export async function POST(request: NextRequest) {
  const clientIp = getClientIp(request.headers);
  const rate = aiInsightsRateLimiter.check(`ai-insights:${clientIp}`);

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

  const parsed = aiInsightsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { calculatedData, apiKey, model } = parsed.data;
  if (!apiKey) {
    return NextResponse.json(
      { enabled: false },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const targetModel = model || DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent`;

  try {
    const geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: "Interpret only the pre-calculated JSON metrics provided. Do not alter or invent air quality, weather, or ML values.",
            },
          ],
        },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: JSON.stringify(calculatedData),
              },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });

    const data = (await geminiRes.json()) as GeminiGenerateResponse;
    if (!geminiRes.ok) {
      return NextResponse.json(
        {
          enabled: true,
          error:
            data.error?.message ||
            `Gemini upstream error (HTTP ${geminiRes.status}).`,
        },
        {
          status: geminiRes.status >= 400 && geminiRes.status < 500 ? 400 : 502,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim() ?? "";

    return NextResponse.json(
      {
        enabled: true,
        model: targetModel,
        response: text,
        raw: data,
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
      error instanceof Error
        ? error.message
        : "Gemini pass-through request failed.";
    return NextResponse.json(
      { enabled: true, error: message },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
