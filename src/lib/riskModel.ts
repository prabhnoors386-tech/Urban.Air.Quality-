import modelArtifact from "@/data/risk-model.json";
import type {
  CalculateConditions,
  CommuteMode,
  FeatureContribution,
  HourlySeriesPoint,
  RiskLevelCode,
  RiskModelMetrics,
  RiskPredictionInput,
  RiskPredictionResult,
  SimulatorToggles,
  TimeWindowSummary,
  VulnerabilityProfile,
  WhatIfDelta,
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

function classifyDirectionCode(
  points: number
): "INCREASES" | "REDUCES" | "NEUTRAL" {
  if (points > 0.25) return "INCREASES";
  if (points < -0.25) return "REDUCES";
  return "NEUTRAL";
}

export function getModelMetrics(): RiskModelMetrics {
  return {
    modelName: modelArtifact.modelName,
    version: modelArtifact.version,
    lambda: modelArtifact.lambda,
    totalScenarios: modelArtifact.dataset.totalScenarios,
    validationR2: modelArtifact.metrics.validation.r2,
    validationMae: modelArtifact.metrics.validation.mae,
    validationRmse: modelArtifact.metrics.validation.rmse,
  };
}

export function predictPersonalRisk(
  input: RiskPredictionInput
): RiskPredictionResult {
  const features = buildFeatureVector(input);
  const { intercept, weights, means, stds, referenceFeatures } = modelArtifact;

  let baselineScore = intercept;
  const featureDeltas = new Array<number>(features.length);

  for (let j = 0; j < features.length; j++) {
    baselineScore += weights[j] * ((referenceFeatures[j] - means[j]) / stds[j]);
    featureDeltas[j] =
      weights[j] * ((features[j] - referenceFeatures[j]) / stds[j]);
  }

  const rawScore = baselineScore + featureDeltas.reduce((acc, v) => acc + v, 0);
  const exposureScore = Number(clamp(rawScore, 0, 100).toFixed(1));

  const sumIndices = (indices: number[]): number =>
    Number(indices.reduce((sum, idx) => sum + featureDeltas[idx], 0).toFixed(1));

  const grouped: Array<{ key: string; points: number }> = [
    { key: "pm2_5", points: sumIndices([0, 1]) },
    { key: "pm10", points: sumIndices([2, 3]) },
    { key: "nitrogen_dioxide", points: sumIndices([4]) },
    { key: "vulnerability", points: sumIndices([11, 12, 13]) },
    { key: "commute_and_timing", points: sumIndices([5, 6, 7, 8, 9, 10]) },
    { key: "n95_protection", points: sumIndices([14, 15]) },
    { key: "indoor_setup", points: sumIndices([16, 17, 18, 19]) },
  ];

  const featureContributions: FeatureContribution[] = grouped
    .map((entry) => ({
      key: entry.key,
      points: entry.points,
      directionCode: classifyDirectionCode(entry.points),
    }))
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points));

  return {
    exposureScore,
    rawScore: Number(rawScore.toFixed(2)),
    riskLevelCode: getRiskLevelCode(exposureScore),
    baselineScore: Number(baselineScore.toFixed(2)),
    featureContributions,
    metrics: getModelMetrics(),
  };
}

export function simulateIntervention(
  baseInput: RiskPredictionInput,
  toggles: SimulatorToggles
): WhatIfDelta {
  const before = predictPersonalRisk(baseInput);
  const nextCommute: CommuteMode =
    toggles.commuteSwap === "keep" ? baseInput.commuteMode : toggles.commuteSwap;

  const afterInput: RiskPredictionInput = {
    ...baseInput,
    commuteMode: nextCommute,
    peakSmogExposure: toggles.shiftToSafestWindow
      ? Math.min(baseInput.peakSmogExposure, 0.05)
      : baseInput.peakSmogExposure,
    outdoorHours:
      nextCommute === "wfh" && baseInput.commuteMode !== "wfh"
        ? Math.max(0.4, Number((baseInput.outdoorHours * 0.45).toFixed(2)))
        : baseInput.outdoorHours,
    wearsN95: baseInput.wearsN95 || toggles.wearN95,
    hasHepa: baseInput.hasHepa || toggles.enableHepa,
    indoorMitigation: baseInput.indoorMitigation || toggles.enableWetMopSealing,
  };

  const after = predictPersonalRisk(afterInput);
  const deltaPoints = Number(
    Math.max(0, before.exposureScore - after.exposureScore).toFixed(1)
  );
  const reductionPct =
    before.exposureScore > 0
      ? Number(((deltaPoints / before.exposureScore) * 100).toFixed(1))
      : 0;

  const co2SavedGramsPerDay = Math.max(
    0,
    DAILY_COMMUTE_CO2_GRAMS[baseInput.commuteMode] -
      DAILY_COMMUTE_CO2_GRAMS[afterInput.commuteMode]
  );

  return {
    afterScore: after.exposureScore,
    deltaPoints,
    reductionPct,
    co2SavedGramsPerDay,
  };
}

const NO_TOGGLES: SimulatorToggles = {
  shiftToSafestWindow: false,
  wearN95: false,
  enableHepa: false,
  enableWetMopSealing: false,
  commuteSwap: "keep",
};

export function computeWhatIfDeltas(baseInput: RiskPredictionInput) {
  return {
    wearN95: simulateIntervention(baseInput, { ...NO_TOGGLES, wearN95: true }),
    enablePurifier: simulateIntervention(baseInput, {
      ...NO_TOGGLES,
      enableHepa: true,
    }),
    shiftToSafestWindow: simulateIntervention(baseInput, {
      ...NO_TOGGLES,
      shiftToSafestWindow: true,
    }),
    commuteMetroBus: simulateIntervention(baseInput, {
      ...NO_TOGGLES,
      commuteSwap: "metro_bus",
    }),
    commuteCarpool: simulateIntervention(baseInput, {
      ...NO_TOGGLES,
      commuteSwap: "carpool",
    }),
    commuteWfh: simulateIntervention(baseInput, {
      ...NO_TOGGLES,
      commuteSwap: "wfh",
    }),
    combinedProtective: simulateIntervention(baseInput, {
      shiftToSafestWindow: true,
      wearN95: true,
      enableHepa: true,
      enableWetMopSealing: true,
      commuteSwap:
        baseInput.commuteMode === "solo_car" ||
        baseInput.commuteMode === "two_wheeler"
          ? "metro_bus"
          : "keep",
    }),
  };
}

export function estimatePeakOverlap(
  currentAqi: number,
  safestWindow: TimeWindowSummary,
  peakWindow: TimeWindowSummary,
  hourlySeries: HourlySeriesPoint[]
): number {
  const span = Math.max(10, peakWindow.avgAqi - safestWindow.avgAqi);
  const ratio = (currentAqi - safestWindow.avgAqi) / span;
  const inPeak =
    hourlySeries[0] &&
    (peakWindow.startIndex === 0 || peakWindow.endIndex === 0)
      ? 0.25
      : 0;
  return Number(clamp(ratio * 0.75 + inPeak + 0.15, 0.05, 0.95).toFixed(3));
}

function mapVulnerability(
  val?: VulnerabilityProfile | number
): VulnerabilityProfile {
  if (typeof val === "string") return val;
  if (typeof val === "number") {
    if (val >= 1.4) return "senior_respiratory";
    if (val >= 1.2) return "children";
    if (val >= 1.05) return "athlete_student";
    return "commuter";
  }
  return "commuter";
}

function mapCommute(
  commuteFactor?: CommuteMode | number,
  mode?: CalculateConditions["mode"]
): CommuteMode {
  if (typeof commuteFactor === "string") return commuteFactor;
  if (typeof commuteFactor === "number") {
    if (commuteFactor >= 1.4) return "two_wheeler";
    if (commuteFactor >= 1.15) return "solo_car";
    if (commuteFactor >= 0.95) return "carpool";
    if (commuteFactor >= 0.6) return "metro_bus";
    return "wfh";
  }
  if (
    mode === "two_wheeler" ||
    mode === "solo_car" ||
    mode === "carpool" ||
    mode === "metro_bus" ||
    mode === "wfh"
  ) {
    return mode;
  }
  if (mode === "home") return "wfh";
  return "metro_bus";
}

export function resolveRiskInputFromConditions(params: {
  pm25: number;
  pm10: number;
  no2: number;
  peakSmogExposure: number;
  conditions?: CalculateConditions;
}): RiskPredictionInput {
  const c = params.conditions ?? {};
  const commuteMode = mapCommute(c.commuteFactor, c.mode);
  const profile = mapVulnerability(c.vulnerabilityFactor);
  const outdoorHours =
    c.outdoorHours ??
    (c.mode === "home" ? 0.8 : c.mode === "outside" ? 3.0 : 1.5);

  return {
    pm25: params.pm25,
    pm10: params.pm10,
    no2: params.no2,
    outdoorHours,
    peakSmogExposure: params.peakSmogExposure,
    commuteMode,
    profile,
    wearsN95: c.hasN95 ?? false,
    hasHepa: c.hasPurifier ?? false,
    indoorMitigation: c.mode === "home" || Boolean(c.hasPurifier),
  };
}
