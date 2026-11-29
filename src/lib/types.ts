export type PollutantKey =
  | "pm2_5"
  | "pm10"
  | "nitrogen_dioxide"
  | "sulphur_dioxide"
  | "ozone"
  | "carbon_monoxide";

export type CategoryCode =
  | "GOOD"
  | "SATISFACTORY"
  | "MODERATE"
  | "POOR"
  | "VERY_POOR"
  | "SEVERE";

export type RiskLevelCode = "LOW" | "ELEVATED" | "HIGH" | "CRITICAL";

export type AreaType = "village" | "campus" | "town" | "city" | "region";

export type CommuteMode =
  | "two_wheeler"
  | "solo_car"
  | "carpool"
  | "metro_bus"
  | "wfh";

export type VulnerabilityProfile =
  | "children"
  | "senior_respiratory"
  | "commuter"
  | "athlete_student";

export interface PollutantSnapshot {
  pm2_5: number | null;
  pm10: number | null;
  nitrogen_dioxide: number | null;
  sulphur_dioxide: number | null;
  ozone: number | null;
  carbon_monoxide: number | null;
}

export interface HourlyPollutantRow extends PollutantSnapshot {
  timeIso: string;
}

export interface PollutantMetric {
  concentration: number;
  instantaneous: number | null;
  unit: "ug/m3" | "mg/m3";
  averagingWindowHours: 24 | 8;
  sampleHours: number;
  subIndex: number;
}

export interface NaqiResult {
  aqi: number;
  categoryCode: CategoryCode;
  dominantPollutant: PollutantKey;
  pollutants: Record<PollutantKey, PollutantMetric | null>;
}

export interface HourlyMetricPoint {
  time: string;
  aqi: number;
  categoryCode: CategoryCode;
  dominantPollutant: PollutantKey;
  pm2_5: number | null;
  pm10: number | null;
  nitrogen_dioxide: number | null;
  ozone: number | null;
  carbon_monoxide: number | null;
  sulphur_dioxide: number | null;
  temperatureC: number | null;
  relativeHumidityPct: number | null;
  windSpeedKmh: number | null;
  surfacePressureHpa: number | null;
}

export interface WindowSummary {
  startTime: string;
  endTime: string;
  avgAqi: number;
  avgPm25: number;
  startIndex: number;
  endIndex: number;
}

export interface WeatherMetrics {
  temperatureC: number | null;
  relativeHumidityPct: number | null;
  windSpeedKmh: number | null;
  surfacePressureHpa: number | null;
}

export interface ResolvedPlace {
  locality: string;
  district: string | null;
  state: string | null;
  country: string;
  areaType: AreaType;
}

export interface NearestCenter {
  name: string;
  distanceKm: number;
  latitude: number;
  longitude: number;
  provider: string;
}

export interface LocationApiResponse {
  resolvedPlace: ResolvedPlace;
  nearestCenter: NearestCenter | null;
}

export interface CalculateConditionsInput {
  mode?: CommuteMode | "indoor" | "outdoor";
  vulnerabilityFactor?: VulnerabilityProfile | number;
  commuteFactor?: CommuteMode | number;
  outdoorHours?: number;
  hasN95?: boolean;
  hasPurifier?: boolean;
}

export interface RiskPredictionInput {
  pm25: number;
  pm10: number;
  no2: number;
  outdoorHours: number;
  peakSmogExposure: number;
  commuteMode: CommuteMode;
  profile: VulnerabilityProfile;
  wearsN95: boolean;
  hasHepa: boolean;
  indoorMitigation: boolean;
}

export interface FeatureContribution {
  key: string;
  points: number;
}

export interface WhatIfDeltaEntry {
  exposureScore: number;
  deltaPoints: number;
  relativeReductionPct: number;
  estimatedCo2SavedGramsPerDay: number;
}

export interface WhatIfDeltas {
  shiftToSafestWindow: WhatIfDeltaEntry;
  wearN95: WhatIfDeltaEntry;
  enablePurifier: WhatIfDeltaEntry;
  metroBusSwap: WhatIfDeltaEntry;
  wfhSwap: WhatIfDeltaEntry;
  combinedMitigation: WhatIfDeltaEntry;
  withN95Score: number;
  withCleanCommuteScore: number;
  withSafestHourScore: number;
  withIndoorShieldScore: number;
  dailyCo2SavedGrams: number;
}

export interface RiskModelMetrics {
  modelName: string;
  version: string;
  lambda: number;
  totalScenarios: number;
  trainScenarios: number;
  validationScenarios: number;
  validationR2: number;
  validationMae: number;
  validationRmse: number;
}

export interface MlCalculationOutput {
  exposureScore: number;
  riskLevelCode: RiskLevelCode;
  featureContributions: FeatureContribution[];
  whatIfDeltas: WhatIfDeltas;
  metrics: RiskModelMetrics;
  baseInput?: RiskPredictionInput;
}

export interface CalculateApiResponse {
  aqi: number;
  categoryCode: CategoryCode;
  dominantPollutant: PollutantKey;
  pollutants: Record<PollutantKey, PollutantMetric | null>;
  safestWindow: WindowSummary;
  peakWindow: WindowSummary;
  hourlySeries: HourlyMetricPoint[];
  weather: WeatherMetrics;
  ml: MlCalculationOutput;
}

export interface AiInsightsApiResponse {
  enabled: boolean;
  model?: string;
  insights?: string;
}
