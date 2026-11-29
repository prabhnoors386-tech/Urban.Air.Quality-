import { z } from "zod";
import type {
  CalculateConditionsInput,
  CommuteMode,
  RiskPredictionInput,
  VulnerabilityProfile,
} from "@/lib/types";

const PROMPT_INJECTION_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system|core)\s+(instructions|rules|prompt|constraints)\b/i,
    reason: "Instruction override phrase detected.",
  },
  {
    pattern:
      /\b(reveal|show|print|dump|leak|output|repeat)\s+(the\s+|your\s+)?(system\s+prompt|hidden\s+instructions|developer\s+message|env|api\s*key|secret)\b/i,
    reason: "System prompt or secret extraction pattern detected.",
  },
  {
    pattern: /<\s*script\b|javascript\s*:|on(error|load|click)\s*=/i,
    reason: "Embedded script markup detected.",
  },
  {
    pattern: /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/,
    reason: "Unsupported control character detected.",
  },
];

export function detectPromptInjection(input: string): {
  safe: boolean;
  reason?: string;
} {
  for (const rule of PROMPT_INJECTION_PATTERNS) {
    if (rule.pattern.test(input)) {
      return { safe: false, reason: rule.reason };
    }
  }
  return { safe: true };
}

export const vulnerabilityProfileSchema = z.enum([
  "children",
  "senior_respiratory",
  "commuter",
  "athlete_student",
]);

export const commuteModeSchema = z.enum([
  "two_wheeler",
  "solo_car",
  "carpool",
  "metro_bus",
  "wfh",
]);

export const locationQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lon: z.coerce.number().finite().min(-180).max(180),
});

export const calculateConditionsSchema = z.object({
  mode: z
    .union([commuteModeSchema, z.enum(["indoor", "outdoor"])])
    .optional(),
  vulnerabilityFactor: z
    .union([vulnerabilityProfileSchema, z.number().finite().min(0.5).max(3)])
    .optional(),
  commuteFactor: z
    .union([commuteModeSchema, z.number().finite().min(0.2).max(3)])
    .optional(),
  outdoorHours: z.number().finite().min(0.2).max(12).optional(),
  hasN95: z.boolean().optional(),
  hasPurifier: z.boolean().optional(),
});

export const calculateRequestSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  conditions: calculateConditionsSchema.optional(),
});

export const aiInsightsRequestSchema = z.object({
  calculatedData: z
    .record(z.unknown())
    .refine((obj) => Object.keys(obj).length > 0, {
      message: "calculatedData must be a non-empty JSON object.",
    }),
  apiKey: z
    .string()
    .trim()
    .max(256)
    .optional(),
  model: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]+$/, "Invalid model identifier.")
    .max(64)
    .optional(),
});

function resolveProfile(
  vulnerabilityFactor?: VulnerabilityProfile | number
): VulnerabilityProfile {
  if (typeof vulnerabilityFactor === "string") {
    return vulnerabilityFactor;
  }
  if (typeof vulnerabilityFactor === "number") {
    if (vulnerabilityFactor >= 1.5) return "senior_respiratory";
    if (vulnerabilityFactor >= 1.25) return "children";
    if (vulnerabilityFactor >= 1.1) return "athlete_student";
  }
  return "commuter";
}

function resolveCommuteMode(conditions?: CalculateConditionsInput): CommuteMode {
  const cf = conditions?.commuteFactor;
  if (typeof cf === "string") return cf;
  if (typeof cf === "number") {
    if (cf >= 1.8) return "two_wheeler";
    if (cf >= 1.3) return "solo_car";
    if (cf >= 1.0) return "carpool";
    if (cf >= 0.5) return "metro_bus";
    return "wfh";
  }

  const mode = conditions?.mode;
  if (mode === "indoor") return "wfh";
  if (mode === "outdoor") return "two_wheeler";
  if (mode) return mode;
  return "metro_bus";
}

export function buildRiskInputFromConditions(params: {
  pm25: number;
  pm10: number;
  no2: number;
  peakSmogExposure: number;
  conditions?: CalculateConditionsInput;
}): RiskPredictionInput {
  const { pm25, pm10, no2, peakSmogExposure, conditions } = params;
  return {
    pm25,
    pm10,
    no2,
    outdoorHours: conditions?.outdoorHours ?? 1.5,
    peakSmogExposure,
    commuteMode: resolveCommuteMode(conditions),
    profile: resolveProfile(conditions?.vulnerabilityFactor),
    wearsN95: conditions?.hasN95 ?? false,
    hasHepa: conditions?.hasPurifier ?? false,
    indoorMitigation: false,
  };
}
