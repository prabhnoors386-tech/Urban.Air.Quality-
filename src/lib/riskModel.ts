import modelArtifact from "@/data/risk-model.json";
import type {
  CommuteMode,
  FeatureContribution,
  HourlyMetricPoint,
  RiskLevelCode,
  RiskModelMetrics,
  RiskPredictionInput,
  WhatIfDeltaEntry,
  WhatIfDeltas,
  WindowSummary,
} from "@/lib/types";

const DAILY_COMMUTE_CO2_GRAMS: Record<CommuteMode, number> = {
  solo_car: 2720,
  carpool: 1088,
  two_wheeler: 880,
  metro_bus: 512,
  wfh: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildFeatureVector(input: RiskPredictionInput): number[] {
  const pm25Capped = clamp(input.pm25, 0, 500);
  const pm10Capped = clamp(input.pm10, 0, 600);
  const no2Capped = clamp(input.no2, 0, 400);

  const pm25Linear = pm25Capped / 100;
  const pm25Log = Math.log1p(pm25Capped) / Math.log1p(500);
  const pm10Linear = pm10Capped / 100;
  const pm10Log = Math.log1p(pm10Capped) / Math.log1p(600);
  const no2Linear = no2Capped / 100;

  const outdoorHours = clamp(input.outdoorHours, 0.2, 8);
  const peakSmogExposure = clamp(input.peakSmogExposure, 0, 1);

  const commuteTwoWheeler = input.commuteMode === "two_wheeler" ? 1 : 0;
  const commuteSoloCar = input.commuteMode === "solo_car" ? 1 : 0;
  const commuteCarpool = input.commuteMode === "carpool" ? 1 : 0;
  const commuteMetroBus = input.commuteMode === "metro_bus" ? 1 : 0;

  const profileChildren = input.profile === "children" ? 1 : 0;
  const profileSenior = input.profile === "senior_respiratory" ? 1 : 0;
  const profileAthlete = input.profile === "athlete_student" ? 1 : 0;

  const n95Flag = input.wearsN95 ? 1 : 0;
  const outdoorFactor = clamp(
    (outdoorHours / 4) * (0.55 + 0.45 * (commuteTwoWheeler ? 1.2 : 0.7)),
    0.25,
    1.35
  );
  const n95PmInteraction = n95Flag * pm25Log * outdoorFactor;

  const hepaFlag = input.hasHepa ? 1 : 0;
  const hepaPmInteraction = hepaFlag * pm25Log;

  const indoorMitigationFlag = input.indoorMitigation ? 1 : 0;
  const indoorMitigationPmInteraction = indoorMitigationFlag * pm25Log;

  return [
    pm25Linear,
    pm25Log,
    pm10Linear,
    pm10Log,
    no2Linear,
    outdoorHours,
    peakSmogExposure,
    commuteTwoWheeler,
    commuteSoloCar,
    commuteCarpool,
    commuteMetroBus,
    profileChildren,
    profileSenior,
    profileAthlete,
    n95Flag,
    n95PmInteraction,
    hepaFlag,
    hepaPmInteraction,
    indoorMitigationFlag,
    indoorMitigationPmInteraction,
  ];
}

export function getRiskLevelCode(score: number): RiskLevelCode {
  if (score <= 25) return "LOW";
  if (score <= 50) return "ELEVATED";
  if (score <= 75) return "HIGH";
  return "CRITICAL";
}

export function getModelMetrics(): RiskModelMetrics {
  return {
    modelName: modelArtifact.modelName,
    version: modelArtifact.version,
    lambda: modelArtifact.lambda,
    totalScenarios: modelArtifact.dataset.totalScenarios,
    trainScenarios: modelArtifact.dataset.trainScenarios,
    validationScenarios: modelArtifact.dataset.validationScenarios,
    validationR2: modelArtifact.metrics.validation.r2,
    validationMae: modelArtifact.metrics.validation.mae,
    validationRmse: modelArtifact.metrics.validation.rmse,
  };
}

export function predictPersonalRisk(input: RiskPredictionInput): {
  exposureScore: number;
  rawScore: number;
  riskLevelCode: RiskLevelCode;
  baselineScore: number;
  featureContributions: FeatureContribution[];
  metrics: RiskModelMetrics;
} {
  const features = buildFeatureVector(input);
  const { intercept, weights, means, stds, referenceFeatures } = modelArtifact;

  let baselineScore = intercept;
  const featureDeltas = new Array<number>(features.length);

  for (let j = 0; j < features.length; j++) {
    baselineScore += weights[j] * ((referenceFeatures[j] - means[j]) / stds[j]);
    featureDeltas[j] = weights[j] * ((features[j] - referenceFeatures[j]) / stds[j]);
  }

  const rawScore = baselineScore + featureDeltas.reduce((acc, v) => acc + v, 0);
  const exposureScore = Number(clamp(rawScore, 0, 100).toFixed(1));

  const sumIndices = (indices: number[]): number =>
    Number(indices.reduce((sum, idx) => sum + featureDeltas[idx], 0).toFixed(1));

  const featureContributions: FeatureContribution[] = [
    { key: "pm25", points: sumIndices([0, 1]) },
    { key: "pm10", points: sumIndices([2, 3]) },
    { key: "no2", points: sumIndices([4]) },
    { key: "vulnerability", points: sumIndices([11, 12, 13]) },
    { key: "commuteAndTiming", points: sumIndices([5, 6, 7, 8, 9, 10]) },
    { key: "n95Protection", points: sumIndices([14, 15]) },
    { key: "indoorSetup", points: sumIndices([16, 17, 18, 19]) },
  ].sort((a, b) => Math.abs(b.points) - Math.abs(a.points));

  return {
    exposureScore,
    rawScore: Number(rawScore.toFixed(2)),
    riskLevelCode: getRiskLevelCode(exposureScore),
    baselineScore: Number(baselineScore.toFixed(2)),
    featureContributions,
    metrics: getModelMetrics(),
  };
}

export function evaluateWhatIfScenario(
  baseInput: RiskPredictionInput,
  patch: Partial<RiskPredictionInput>
): WhatIfDeltaEntry {
  const baseScore = predictPersonalRisk(baseInput).exposureScore;
  const nextInput: RiskPredictionInput = {
    ...baseInput,
    ...patch,
    outdoorHours:
      patch.commuteMode === "wfh" && baseInput.commuteMode !== "wfh"
        ? Math.max(0.4, Number((baseInput.outdoorHours * 0.45).toFixed(2)))
        : (patch.outdoorHours ?? baseInput.outdoorHours),
  };

  const nextScore = predictPersonalRisk(nextInput).exposureScore;
  const deltaPoints = Number((nextScore - baseScore).toFixed(1));
  const reduction = Math.max(0, baseScore - nextScore);
  const relativeReductionPct =
    baseScore > 0 ? Number(((reduction / baseScore) * 100).toFixed(1)) : 0;

  const baseCo2 = DAILY_COMMUTE_CO2_GRAMS[baseInput.commuteMode];
  const nextCo2 = DAILY_COMMUTE_CO2_GRAMS[nextInput.commuteMode];

  return {
    exposureScore: nextScore,
    deltaPoints,
    relativeReductionPct,
    estimatedCo2SavedGramsPerDay: Math.max(0, baseCo2 - nextCo2),
  };
}

export function computeWhatIfDeltas(baseInput: RiskPredictionInput): WhatIfDeltas {
  const shiftToSafestWindow = evaluateWhatIfScenario(baseInput, {
    peakSmogExposure: Math.min(baseInput.peakSmogExposure, 0.05),
  });
  const wearN95 = evaluateWhatIfScenario(baseInput, { wearsN95: true });
  const enablePurifier = evaluateWhatIfScenario(baseInput, { hasHepa: true });
  const metroBusSwap = evaluateWhatIfScenario(baseInput, {
    commuteMode: "metro_bus",
  });
  const wfhSwap = evaluateWhatIfScenario(baseInput, { commuteMode: "wfh" });
  const indoorShield = evaluateWhatIfScenario(baseInput, {
    hasHepa: true,
    indoorMitigation: true,
  });
  const combinedMitigation = evaluateWhatIfScenario(baseInput, {
    peakSmogExposure: Math.min(baseInput.peakSmogExposure, 0.05),
    wearsN95: true,
    hasHepa: true,
    indoorMitigation: true,
    commuteMode: "wfh",
  });

  return {
    shiftToSafestWindow,
    wearN95,
    enablePurifier,
    metroBusSwap,
    wfhSwap,
    combinedMitigation,
    withN95Score: wearN95.exposureScore,
    withCleanCommuteScore: metroBusSwap.exposureScore,
    withSafestHourScore: shiftToSafestWindow.exposureScore,
    withIndoorShieldScore: indoorShield.exposureScore,
    dailyCo2SavedGrams: metroBusSwap.estimatedCo2SavedGramsPerDay,
  };
}

export function estimatePeakOverlapFromForecast(
  currentAqi: number,
  safestWindow: WindowSummary,
  peakWindow: WindowSummary,
  hourly: HourlyMetricPoint[]
): number {
  const span = Math.max(10, peakWindow.avgAqi - safestWindow.avgAqi);
  const currentRatio = (currentAqi - safestWindow.avgAqi) / span;
  const nearPeakFactor =
    hourly[0] && peakWindow.startIndex <= 0 && peakWindow.endIndex >= 0 ? 0.25 : 0;
  return Number(clamp(currentRatio * 0.75 + nearPeakFactor + 0.15, 0.05, 0.95).toFixed(3));
}
