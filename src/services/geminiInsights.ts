import type { AiInsightsResponse } from "@/lib/types";
import { fetchJsonStatus } from "@/services/http";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const GEMINI_TIMEOUT_MS = 12000;

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
  };
}

export async function forwardCalculatedDataToGemini(params: {
  calculatedData: Record<string, unknown>;
  apiKey: string;
  model?: string;
}): Promise<{ statusCode: number; body: AiInsightsResponse }> {
  const targetModel = params.model || DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent`;

  const result = await fetchJsonStatus<GeminiGenerateResponse>(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": params.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: "Interpret only the pre-calculated JSON metrics provided. Keep guidance concise and never alter or invent numeric values.",
            },
          ],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: JSON.stringify(params.calculatedData) }],
          },
        ],
      }),
    },
    GEMINI_TIMEOUT_MS
  );

  if (!result.ok || !result.data) {
    return {
      statusCode: result.status >= 400 && result.status < 500 ? 400 : 502,
      body: {
        enabled: true,
        error:
          result.data?.error?.message ||
          `Gemini upstream error (HTTP ${result.status}).`,
      },
    };
  }

  const text =
    result.data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim() ?? "";

  return {
    statusCode: 200,
    body: {
      enabled: true,
      model: targetModel,
      response: text,
    },
  };
}
