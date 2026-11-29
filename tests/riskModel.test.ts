import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import modelArtifact from "@/data/risk-model.json";
import {
  computeWhatIfDeltas,
  getModelMetrics,
  predictPersonalRisk,
  resolveRiskInputFromConditions,
  simulateIntervention,
} from "@/lib/riskModel";
import type { RiskPredictionInput } from "@/lib/types";

describe("VayuRisk-ML Numeric Inference Engine", () => {
  it("keeps risk-model.json strictly under 2 KB with expected Ridge metrics", () => {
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

  it("scales exposureScore monotonically with PM2.5 and returns numeric contributions", () => {
    const base: RiskPredictionInput = {
      pm25: 18,
      pm10: 35,
      no2: 20,
      outdoorHours: 2,
      peakSmogExposure: 0.4,
      commuteMode: "metro_bus",
      profile: "commuter",
      wearsN95: false,
      hasHepa: false,
      indoorMitigation: false,
    };

    const low = predictPersonalRisk(base);
    const high = predictPersonalRisk({
      ...base,
      pm25: 220,
      pm10: 320,
      no2: 95,
    });

    expect(low.exposureScore).toBeGreaterThanOrEqual(0);
    expect(high.exposureScore).toBeLessThanOrEqual(100);
    expect(high.exposureScore).toBeGreaterThan(low.exposureScore);
    expect(high.riskLevelCode).toBe("HIGH");
    expect(high.featureContributions.length).toBe(7);
    for (const item of high.featureContributions) {
      expect(["INCREASES", "REDUCES", "NEUTRAL"]).toContain(item.directionCode);
      expect(typeof item.points).toBe("number");
    }
  });

  it("computes What-If deltas and CO2 savings accurately", () => {
    const base = resolveRiskInputFromConditions({
      pm25: 180,
      pm10: 270,
      no2: 80,
      peakSmogExposure: 0.8,
      conditions: {
        vulnerabilityFactor: "senior_respiratory",
        commuteFactor: "solo_car",
        outdoorHours: 3,
        hasN95: false,
        hasPurifier: false,
      },
    });

    const deltas = computeWhatIfDeltas(base);
    expect(deltas.wearN95.deltaPoints).toBeGreaterThan(0);
    expect(deltas.enablePurifier.deltaPoints).toBeGreaterThan(0);
    expect(deltas.commuteMetroBus.co2SavedGramsPerDay).toBe(2720 - 512);
    expect(deltas.commuteWfh.co2SavedGramsPerDay).toBe(2720);
    expect(deltas.combinedProtective.deltaPoints).toBeGreaterThan(15);

    const directSim = simulateIntervention(base, {
      shiftToSafestWindow: true,
      wearN95: true,
      enableHepa: true,
      enableWetMopSealing: true,
      commuteSwap: "metro_bus",
    });
    expect(directSim.afterScore).toBe(deltas.combinedProtective.afterScore);
  });

  it("maps numeric vulnerabilityFactor and commuteFactor cleanly when conditions are optional", () => {
    const neutral = resolveRiskInputFromConditions({
      pm25: 50,
      pm10: 80,
      no2: 30,
      peakSmogExposure: 0.3,
    });
    expect(neutral.profile).toBe("commuter");
    expect(neutral.commuteMode).toBe("metro_bus");

    const numericMapped = resolveRiskInputFromConditions({
      pm25: 50,
      pm10: 80,
      no2: 30,
      peakSmogExposure: 0.3,
      conditions: {
        vulnerabilityFactor: 1.5,
        commuteFactor: 1.6,
        outdoorHours: 2.5,
        hasN95: true,
        hasPurifier: true,
      },
    });
    expect(numericMapped.profile).toBe("senior_respiratory");
    expect(numericMapped.commuteMode).toBe("two_wheeler");
    expect(numericMapped.wearsN95).toBe(true);
    expect(numericMapped.hasHepa).toBe(true);
  });
});
