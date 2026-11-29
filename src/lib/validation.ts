import { z } from "zod";

const nonEmptyCoordString = z
  .string({ required_error: "Coordinate query parameter is required." })
  .trim()
  .min(1, "Coordinate query parameter cannot be empty.");

export const locationQuerySchema = z.object({
  lat: nonEmptyCoordString.pipe(
    z.coerce
      .number()
      .refine((v) => Number.isFinite(v), "Invalid latitude.")
      .refine((v) => v >= -90 && v <= 90, "Latitude must be between -90 and 90.")
  ),
  lon: nonEmptyCoordString.pipe(
    z.coerce
      .number()
      .refine((v) => Number.isFinite(v), "Invalid longitude.")
      .refine((v) => v >= -180 && v <= 180, "Longitude must be between -180 and 180.")
  ),
});

export const geocodeQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(2, "Search query must be at least 2 characters.")
    .max(120, "Search query must be 120 characters or fewer."),
});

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

export const conditionsSchema = z
  .object({
    mode: z
      .enum([
        "home",
        "outside",
        "commute",
        "custom",
        "two_wheeler",
        "solo_car",
        "carpool",
        "metro_bus",
        "wfh",
      ])
      .optional(),
    vulnerabilityFactor: z
      .union([vulnerabilityProfileSchema, z.number().min(0.5).max(3.0)])
      .optional(),
    commuteFactor: z
      .union([commuteModeSchema, z.number().min(0.5).max(3.0)])
      .optional(),
    outdoorHours: z.number().min(0.2).max(16).optional(),
    hasN95: z.boolean().optional(),
    hasPurifier: z.boolean().optional(),
  })
  .optional();

export const calculateRequestSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  bypassCache: z.boolean().optional(),
  conditions: conditionsSchema,
});

export const aiInsightsRequestSchema = z.object({
  calculatedData: z
    .record(z.unknown())
    .refine(
      (obj) => Object.keys(obj).length > 0,
      "calculatedData must be a non-empty JSON object."
    ),
  apiKey: z.string().trim().max(256).optional(),
  model: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{3,64}$/, "Invalid Gemini model identifier.")
    .optional(),
});
