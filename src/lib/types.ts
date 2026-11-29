export type PollutantKey =
  | "pm2_5"
  | "pm10"
  | "nitrogen_dioxide"
  | "sulphur_dioxide"
  | "ozone"
  | "carbon_monoxide";

export type CpcbCategoryCode =
  | "GOOD"
  | "SATISFACTORY"
  | "MODERATE"
  | "POOR"
  | "VERY_POOR"
  | "SEVERE";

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

export type RiskLevelCode = "LOW" | "ELEVATED" | "HIGH" | "CRITICAL";
export type VerdictLevel = "GOOD" | "CAUTION" | "AVOID";

export interface ResolvedPlace {
  locality: string;
  district: string | null;
  state: string | null;
  country: string | null;
  areaType: AreaType;
}

export interface NearestCenter {
  name: string;
  distanceKm: number;
  latitude: number;
  longitude: number;
  provider: string;
}

export type TelemetryFallbackStatus =
  | "STATION_FOUND"
  | "OPENAQ_KEY_NOT_CONFIGURED"
  | "NO_STATION_WITHIN_25KM"
  | "OPENAQ_UNAVAILABLE";

export interface TelemetryFallbackInfo {
  status: TelemetryFallbackStatus;
  mode: "STATION_AND_GRID" | "MODELLED_GRID_FALLBACK";
  radiusKm: number;
  provider: string;
  message: string;
}

export interface LocationResponse {
  resolvedPlace: ResolvedPlace;
  nearestCenter: NearestCenter | null;
  telemetryFallback: TelemetryFallbackInfo;
}

export interface GeocodeSearchResult {
  id: string;
  name: string;
  displayLabel: string;
  areaType: AreaType;
  district: string | null;
  state: string | null;
  country: string;
  latitude: number;
  longitude: number;
  source: "nominatim" | "open-meteo";
}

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
  instantaneous: number | null;
  rollingAvg: number;
  averagingHours: 24 | 8;
  sampleHours: number;
  unit: string;
  subIndex: number;
}

export interface NaqiResult {
  aqi: number;
  categoryCode: CpcbCategoryCode;
  dominantPollutant: PollutantKey;
  subIndices: Record<PollutantKey, PollutantMetric | null>;
}

export interface TimeWindowSummary {
  startIndex: number;
  endIndex: number;
  startTimeIso: string;
  endTimeIso: string;
  avgAqi: number;
  avgPm25: number;
}

export interface HourlySeriesPoint {
  timeIso: string;
  aqi: number;
  categoryCode: CpcbCategoryCode;
  dominantPollutant: PollutantKey;
  pm2_5: number | null;
  pm10: number | null;
  nitrogen_dioxide: number | null;
  sulphur_dioxide: number | null;
  ozone: number | null;
  carbon_monoxide_mg: number | null;
  temperatureC: number | null;
  relativeHumidityPct: number | null;
  windSpeedKmh: number | null;
  surfacePressureHpa: number | null;
}

export interface WeatherMetrics {
  temperatureC: number | null;
  relativeHumidityPct: number | null;
  windSpeedKmh: number | null;
  surfacePressureHpa: number | null;
}

export interface CalculateConditions {
  mode?: "home" | "outside" | "commute" | "custom" | CommuteMode;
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
  directionCode: "INCREASES" | "REDUCES" | "NEUTRAL";
}

export interface WhatIfDelta {
  afterScore: number;
  deltaPoints: number;
  reductionPct: number;
  co2SavedGramsPerDay: number;
}

export interface SimulatorToggles {
  shiftToSafestWindow: boolean;
  wearN95: boolean;
  enableHepa: boolean;
  enableWetMopSealing: boolean;
  commuteSwap: "keep" | CommuteMode;
}

export interface RiskModelMetrics {
  modelName: string;
  version: string;
  lambda: number;
  totalScenarios: number;
  validationR2: number;
  validationMae: number;
  validationRmse: number;
}

export interface RiskPredictionResult {
  exposureScore: number;
  rawScore: number;
  riskLevelCode: RiskLevelCode;
  baselineScore: number;
  featureContributions: FeatureContribution[];
  metrics: RiskModelMetrics;
}

export interface CalculateResponse {
  aqi: number;
  categoryCode: CpcbCategoryCode;
  dominantPollutant: PollutantKey;
  pollutants: Record<PollutantKey, PollutantMetric | null>;
  safestWindow: TimeWindowSummary;
  peakWindow: TimeWindowSummary;
  hourlySeries: HourlySeriesPoint[];
  weather: WeatherMetrics;
  fetchedAtIso: string;
  cached: boolean;
  ml: {
    exposureScore: number;
    riskLevelCode: RiskLevelCode;
    featureContributions: FeatureContribution[];
    whatIfDeltas: {
      wearN95: WhatIfDelta;
      enablePurifier: WhatIfDelta;
      shiftToSafestWindow: WhatIfDelta;
      commuteMetroBus: WhatIfDelta;
      commuteCarpool: WhatIfDelta;
      commuteWfh: WhatIfDelta;
      combinedProtective: WhatIfDelta;
    };
    metrics: RiskModelMetrics;
  };
}

export interface QuickCityOption {
  id: string;
  name: string;
  district: string;
  state: string;
  country: string;
  areaType: AreaType;
  latitude: number;
  longitude: number;
}

export interface ExposureVerdict {
  level: VerdictLevel;
  headline: string;
  summary: string;
  maskRecommended: boolean;
}

export interface RoutineBlock {
  id: string;
  period: string;
  windowLabel: string;
  title: string;
  detail: string;
}

export interface IndoorStep {
  id: string;
  title: string;
  detail: string;
  priority: "essential" | "recommended";
}

export interface ChecklistItem {
  id: string;
  label: string;
  detail: string;
}

export interface LocalGuidancePlan {
  verdict: ExposureVerdict;
  routines: RoutineBlock[];
  indoorSteps: IndoorStep[];
  checklist: ChecklistItem[];
}

export interface AiInsightsResponse {
  enabled: boolean;
  model?: string;
  response?: string;
  error?: string;
}
