import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import modelArtifact from "@/data/risk-model.json";
import {
  computeWhatIfDeltas,
  getModelMetrics,
  predictPersonalRisk,
} from "@/lib/riskModel";
import type { RiskPredictionInput } from "@/lib/types";

describe("VayuRisk-ML Pure Numerical Engine", () => {
  it("keeps risk-model.json under 2 KB with valid Ridge Regression metrics", () => {
    const modelPath = path.resolve(process.cwd(), "src/data/risk-model.json");
    const sizeBytes = fs.statSync(modelPath).size;
    expect(sizeBytes).toBeLessThan(2048);

    const metrics = getModelMetrics();
    expect(metrics.modelName).toBe("VayuRisk-ML");
    expect(metrics.lambda).toBe(1.5);
    expect(metrics.totalScenarios).toBe(2400);
    expect(metrics.validationR2).toBeGreaterThan(0.95);
    expect(modelArtifact.weights.length).toBe(20);
  });

  it("outputs pure numeric exposureScore, riskLevelCode, and featureContributions monotonically", () => {
    const lowInput: RiskPredictionInput = {
      pm25: 10,
      pm10: 20,
      no2: 12,
      outdoorHours: 0.5,
      peakSmogExposure: 0.0,
      commuteMode: "wfh",
      profile: "commuter",
      wearsN95: false,
      hasHepa: false,
      indoorMitigation: false,
    };

    const low = predictPersonalRisk(lowInput);
    const high = predictPersonalRisk({
      ...lowInput,
      pm25: 240,
      pm10: 360,
      no2: 110,
      outdoorHours: 3,
      peakSmogExposure: 0.8,
      commuteMode: "two_wheeler",
    });

    expect(low.exposureScore).toBeLessThan(high.exposureScore);
    expect(low.riskLevelCode).toBe("LOW");
    expect(["HIGH", "CRITICAL"]).toContain(high.riskLevelCode);
    expect(high.featureContributions.length).toBe(7);
    for (const contrib of high.featureContributions) {
      expect(typeof contrib.key).toBe("string");
      expect(typeof contrib.points).toBe("number");
    }
  });

  it("computes What-If deltas and daily CO2 savings deterministically", () => {
    const base: RiskPredictionInput = {
      pm25: 180,
      pm10: 270,
      no2: 80,
      outdoorHours: 3,
      peakSmogExposure: 0.8,
      commuteMode: "solo_car",
      profile: "senior_respiratory",
      wearsN95: false,
      hasHepa: false,
      indoorMitigation: false,
    };

    const deltas = computeWhatIfDeltas(base);
    expect(deltas.wearN95.deltaPoints).toBeLessThan(0);
    expect(deltas.enablePurifier.deltaPoints).toBeLessThan(0);
    expect(deltas.metroBusSwap.estimatedCo2SavedGramsPerDay).toBe(2720 - 512);
    expect(deltas.wfhSwap.estimatedCo2SavedGramsPerDay).toBe(2720);
    expect(deltas.withN95Score).toBe(deltas.wearN95.exposureScore);
    expect(deltas.withCleanCommuteScore).toBe(deltas.metroBusSwap.exposureScore);
    expect(deltas.withSafestHourScore).toBe(deltas.shiftToSafestWindow.exposureScore);
    expect(deltas.withIndoorShieldScore).toBeLessThan(predictPersonalRisk(base).exposureScore);
    expect(deltas.dailyCo2SavedGrams).toBe(2720 - 512);
    expect(deltas.combinedMitigation.exposureScore).toBeLessThan(
      predictPersonalRisk(base).exposureScore
    );
  });
});
