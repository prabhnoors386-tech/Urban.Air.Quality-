import type {
  CalculateConditions,
  CommuteMode,
  PollutantKey,
  QuickCityOption,
  VulnerabilityProfile,
} from "@/lib/types";

export const DEFAULT_TIMEZONE = "Asia/Kolkata";
export const DEFAULT_COUNTRY = "India";

export const QUICK_INDIAN_CITIES: readonly QuickCityOption[] = [
  {
    id: "city-amritsar",
    name: "Amritsar",
    district: "Amritsar",
    state: "Punjab",
    country: "India",
    areaType: "city",
    latitude: 31.634,
    longitude: 74.8723,
  },
  {
    id: "city-delhi",
    name: "Delhi",
    district: "New Delhi",
    state: "Delhi",
    country: "India",
    areaType: "city",
    latitude: 28.6139,
    longitude: 77.209,
  },
  {
    id: "city-mumbai",
    name: "Mumbai",
    district: "Mumbai Suburban",
    state: "Maharashtra",
    country: "India",
    areaType: "city",
    latitude: 19.076,
    longitude: 72.8777,
  },
  {
    id: "city-kolkata",
    name: "Kolkata",
    district: "Kolkata",
    state: "West Bengal",
    country: "India",
    areaType: "city",
    latitude: 22.5726,
    longitude: 88.3639,
  },
];

export const DEFAULT_CITY = QUICK_INDIAN_CITIES[1]; // Delhi default

export const DEFAULT_CONDITIONS: Required<
  Pick<
    CalculateConditions,
    "vulnerabilityFactor" | "commuteFactor" | "outdoorHours" | "hasN95" | "hasPurifier"
  >
> = {
  vulnerabilityFactor: "commuter",
  commuteFactor: "metro_bus",
  outdoorHours: 1.5,
  hasN95: false,
  hasPurifier: false,
};

export const VULNERABILITY_OPTIONS: ReadonlyArray<{
  value: VulnerabilityProfile;
  label: string;
}> = [
  { value: "commuter", label: "Standard Adult / Commuter" },
  { value: "children", label: "Young Children in Household" },
  { value: "senior_respiratory", label: "Senior / Respiratory Sensitivity" },
  { value: "athlete_student", label: "Student / Outdoor Athlete" },
];

export const COMMUTE_OPTIONS: ReadonlyArray<{
  value: CommuteMode;
  label: string;
}> = [
  { value: "metro_bus", label: "Metro / Electric Bus" },
  { value: "two_wheeler", label: "Two-Wheeler / Scooter" },
  { value: "solo_car", label: "Solo Car" },
  { value: "carpool", label: "Carpool" },
  { value: "wfh", label: "Work / Study from Home" },
];

export const POLLUTANT_DISPLAY_META: Record<
  PollutantKey,
  { label: string; unit: string }
> = {
  pm2_5: { label: "PM2.5", unit: "µg/m³" },
  pm10: { label: "PM10", unit: "µg/m³" },
  nitrogen_dioxide: { label: "NO₂", unit: "µg/m³" },
  sulphur_dioxide: { label: "SO₂", unit: "µg/m³" },
  ozone: { label: "O₃", unit: "µg/m³" },
  carbon_monoxide: { label: "CO", unit: "mg/m³" },
};

export const DRIVER_LABELS: Record<string, string> = {
  pm2_5: "24h Rolling PM2.5 Load",
  pm10: "24h Rolling PM10 Dust",
  nitrogen_dioxide: "Traffic NO₂ Load",
  vulnerability: "Household Sensitivity",
  commute_and_timing: "Commute & Outdoor Timing",
  n95_protection: "N95 Respirator Barrier",
  indoor_setup: "Indoor Purifier & Sealing",
};
