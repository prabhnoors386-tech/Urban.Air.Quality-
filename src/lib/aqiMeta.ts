import { DEFAULT_TIMEZONE } from "@/lib/indianDefaults";
import type {
  CpcbCategoryCode,
  ExposureVerdict,
  RiskLevelCode,
  VulnerabilityProfile,
} from "@/lib/types";

export interface CategoryStyle {
  label: string;
  badgeClasses: string;
  barClasses: string;
  strokeHex: string;
}

export const CPCB_CATEGORY_STYLES: Record<CpcbCategoryCode, CategoryStyle> = {
  GOOD: {
    label: "Good",
    badgeClasses: "bg-emerald-100 text-emerald-900 border-emerald-300",
    barClasses: "bg-emerald-600",
    strokeHex: "#059669",
  },
  SATISFACTORY: {
    label: "Satisfactory",
    badgeClasses: "bg-lime-100 text-lime-900 border-lime-300",
    barClasses: "bg-lime-600",
    strokeHex: "#65a30d",
  },
  MODERATE: {
    label: "Moderate",
    badgeClasses: "bg-amber-100 text-amber-900 border-amber-300",
    barClasses: "bg-amber-500",
    strokeHex: "#d97706",
  },
  POOR: {
    label: "Poor",
    badgeClasses: "bg-orange-100 text-orange-950 border-orange-300",
    barClasses: "bg-orange-600",
    strokeHex: "#ea580c",
  },
  VERY_POOR: {
    label: "Very Poor",
    badgeClasses: "bg-rose-100 text-rose-950 border-rose-300",
    barClasses: "bg-rose-600",
    strokeHex: "#e11d48",
  },
  SEVERE: {
    label: "Severe",
    badgeClasses: "bg-red-900 text-white border-red-950",
    barClasses: "bg-red-800",
    strokeHex: "#991b1b",
  },
};

export const RISK_LEVEL_STYLES: Record<
  RiskLevelCode,
  { label: string; pillClasses: string; strokeHex: string }
> = {
  LOW: {
    label: "Low Risk",
    pillClasses: "bg-emerald-100 text-emerald-900 border-emerald-300",
    strokeHex: "#059669",
  },
  ELEVATED: {
    label: "Elevated Risk",
    pillClasses: "bg-amber-100 text-amber-900 border-amber-300",
    strokeHex: "#d97706",
  },
  HIGH: {
    label: "High Risk",
    pillClasses: "bg-orange-100 text-orange-950 border-orange-300",
    strokeHex: "#ea580c",
  },
  CRITICAL: {
    label: "Critical Risk",
    pillClasses: "bg-rose-100 text-rose-950 border-rose-300",
    strokeHex: "#be123c",
  },
};

export function getSubIndexBarClass(subIndex: number): string {
  if (subIndex <= 50) return "bg-emerald-600";
  if (subIndex <= 100) return "bg-lime-600";
  if (subIndex <= 200) return "bg-amber-500";
  if (subIndex <= 300) return "bg-orange-600";
  if (subIndex <= 400) return "bg-rose-600";
  return "bg-red-800";
}

export function formatIsoTimeShort(isoHourStr: string): string {
  const match = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(isoHourStr);
  return match ? match[1] : isoHourStr;
}

export function formatIsoTimeIst(isoHourStr: string): string {
  return `${formatIsoTimeShort(isoHourStr)} IST`;
}

export function formatIstTimestamp(dateInput: Date | string): string {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) {
    return "Invalid IST timestamp";
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DEFAULT_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  return `${map.get("day")} ${map.get("month")} ${map.get("year")}, ${map.get("hour")}:${map.get("minute")}:${map.get("second")} IST`;
}

export function computeExposureVerdict(
  aqi: number,
  categoryCode: CpcbCategoryCode,
  profile: VulnerabilityProfile,
  exposureScore: number
): ExposureVerdict {
  const categoryLabel = CPCB_CATEGORY_STYLES[categoryCode].label;
  const sensitive = profile === "children" || profile === "senior_respiratory";

  if (aqi > 200 || exposureScore >= 68) {
    return {
      level: "AVOID",
      headline: "Avoid prolonged outdoor exertion",
      summary: `CPCB NAQI ${aqi} (${categoryLabel}) raises respiratory load. Move exercise indoors, ventilate briefly only in the cleanest 2h window, and use a fitted N95 outdoors.`,
      maskRecommended: true,
    };
  }

  if (aqi > 100 || (sensitive && aqi > 75) || exposureScore >= 42) {
    return {
      level: "CAUTION",
      headline: "Limit peak exposure & time outdoor errands",
      summary: `CPCB NAQI ${aqi} (${categoryLabel}) calls for timed outings. Avoid peak smog hours and heavy traffic corridors; prefer metro/bus or WFH when possible.`,
      maskRecommended: aqi > 130 || sensitive,
    };
  }

  return {
    level: "GOOD",
    headline: "Comfortable for normal outdoor routines",
    summary: `CPCB NAQI ${aqi} (${categoryLabel}) sits within low-burden limits. Ideal window for cross-ventilation, outdoor walks, and low-emission commuting.`,
    maskRecommended: false,
  };
}
