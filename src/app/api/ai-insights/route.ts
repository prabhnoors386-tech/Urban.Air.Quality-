import { NextRequest, NextResponse } from "next/server";
import { aiInsightsRateLimiter, getClientIp } from "@/lib/rateLimit";
import type { AiInsightsApiResponse } from "@/lib/types";
import {
  aiInsightsRequestSchema,
  detectPromptInjection,
} from "@/lib/validation";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const GEMINI_TIMEOUT_MS = 12000;

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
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
    const disabled: AiInsightsApiResponse = { enabled: false };
    return NextResponse.json(disabled, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const serializedData = JSON.stringify(calculatedData);
  const safety = detectPromptInjection(serializedData);
  if (!safety.safe) {
    return NextResponse.json(
      { error: safety.reason ?? "Unsafe calculatedData payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const targetModel = model || DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: "You are VayuSetu's air-quality analyst. Interpret ONLY the provided pre-calculated JSON numbers (CPCB AQI, pollutants, safestWindow, peakWindow, weather, and VayuRisk-ML scores). Never invent or alter any number. Output concise sections: 1) Summary Verdict, 2) Tailored Daily Routine (anchored to safestWindow and peakWindow), and 3) Indoor & Commute Steps.",
              },
            ],
          },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Generate tailored daily routines and indoor steps strictly from this pre-calculated telemetry JSON:\n${serializedData}`,
                },
              ],
            },
          ],
      }),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      cache: "no-store",
    });

    const json = (await res.json()) as GeminiGenerateContentResponse;
    if (!res.ok) {
      return NextResponse.json(
        {
          error: json.error?.message || `Gemini API returned HTTP ${res.status}.`,
        },
        { status: res.status >= 400 && res.status < 500 ? res.status : 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    const insights =
      json.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim() || "";

    const response: AiInsightsApiResponse = {
      enabled: true,
      model: targetModel,
      insights,
    };

    return NextResponse.json(response, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gemini request failed.";
    return NextResponse.json(
      { error: message },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
