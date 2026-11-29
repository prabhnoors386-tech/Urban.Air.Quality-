import { computeExposureVerdict, formatIsoTimeIst } from "@/lib/aqiMeta";
import type {
  CalculateConditions,
  CalculateResponse,
  ChecklistItem,
  IndoorStep,
  LocalGuidancePlan,
  ResolvedPlace,
  RoutineBlock,
  VulnerabilityProfile,
} from "@/lib/types";

function extractProfile(conditions: CalculateConditions): VulnerabilityProfile {
  const vf = conditions.vulnerabilityFactor;
  if (typeof vf === "string") return vf;
  if (typeof vf === "number") {
    if (vf >= 1.4) return "senior_respiratory";
    if (vf >= 1.2) return "children";
    if (vf >= 1.05) return "athlete_student";
  }
  return "commuter";
}

function buildRoutines(
  data: CalculateResponse,
  place: ResolvedPlace,
  verdictLevel: "GOOD" | "CAUTION" | "AVOID"
): RoutineBlock[] {
  const safestSpan = `${formatIsoTimeIst(data.safestWindow.startTimeIso)} – ${formatIsoTimeIst(data.safestWindow.endTimeIso)}`;
  const peakSpan = `${formatIsoTimeIst(data.peakWindow.startTimeIso)} – ${formatIsoTimeIst(data.peakWindow.endTimeIso)}`;
  const lowWind =
    data.weather.windSpeedKmh !== null && data.weather.windSpeedKmh < 7;

  return [
    {
      id: "safest-window",
      period: "Safest 2h Window",
      windowLabel: safestSpan,
      title:
        verdictLevel === "AVOID"
          ? "Batch essential trips & brief flush"
          : "Best outdoor & cross-ventilation block",
      detail: `Rolling CPCB NAQI dips to ~${data.safestWindow.avgAqi} around ${place.locality}. Schedule outdoor tasks or 10–15 min ventilation here.`,
    },
    {
      id: "peak-window",
      period: "Peak Smog Hold",
      windowLabel: peakSpan,
      title: `Highest 24h burden (~NAQI ${data.peakWindow.avgAqi})`,
      detail: `${
        lowWind
          ? "Light winds slow atmospheric dispersion."
          : "Traffic and boundary-layer trapping elevate exposure."
      } Keep windows closed and move exercise indoors.`,
    },
    {
      id: "commute-shift",
      period: "Transit Window",
      windowLabel: "Daytime Commute",
      title: "Reduce roadside plume exposure",
      detail: `Switching solo car/two-wheeler trips to metro/bus or WFH cuts daily risk by ${data.ml.whatIfDeltas.commuteMetroBus.deltaPoints}–${data.ml.whatIfDeltas.commuteWfh.deltaPoints} pts.`,
    },
    {
      id: "night-recovery",
      period: "Overnight Recovery",
      windowLabel: "21:00 – 05:30 IST",
      title: "Keep bedroom indoor air clean",
      detail:
        "Avoid indoor incense, mosquito coils, or unvented combustion overnight; keep exterior door/window gaps sealed.",
    },
  ];
}

function buildIndoorSteps(
  data: CalculateResponse,
  place: ResolvedPlace,
  hasPurifier: boolean
): IndoorStep[] {
  const isDustHeavy = data.dominantPollutant === "pm10";
  const isRural = place.areaType === "village";

  return [
    {
      id: "step-vent",
      title:
        data.aqi <= 100
          ? "Cross-ventilate opposite windows"
          : "Seal drafts during peak smog hours",
      detail:
        data.aqi <= 100
          ? `Ambient NAQI (${data.aqi}) allows natural ventilation, especially near ${formatIsoTimeIst(data.safestWindow.startTimeIso)}.`
          : `Keep windows shut across ${formatIsoTimeIst(data.peakWindow.startTimeIso)}–${formatIsoTimeIst(data.peakWindow.endTimeIso)} when NAQI peaks near ${data.peakWindow.avgAqi}.`,
      priority: "essential",
    },
    {
      id: "step-mop",
      title: isDustHeavy
        ? "Wet-mop floors twice daily (PM10 dust control)"
        : "Wet-mop instead of dry sweeping",
      detail:
        "Dry brooming re-suspends coarse and fine particulates; damp mopping removes settled dust cleanly.",
      priority: data.aqi > 100 || isDustHeavy ? "essential" : "recommended",
    },
    {
      id: "step-purifier",
      title: hasPurifier
        ? "Keep HEPA purifier running in occupied room"
        : "Use HEPA filtration or MERV-13 box fan in bedroom",
      detail:
        "Keeping bedroom doors closed helps filtration sustain cleaner breathing zones overnight.",
      priority: data.aqi > 150 ? "essential" : "recommended",
    },
    {
      id: "step-smoke",
      title: "Zero indoor combustion sources",
      detail: isRural
        ? "Use vented LPG/electric cooking where possible and avoid indoor biomass or mosquito coils."
        : "Avoid agarbatti/incense, scented candles, and kitchen smoke buildup by running exhaust fans.",
      priority: "essential",
    },
  ];
}

function buildChecklist(
  data: CalculateResponse,
  maskRecommended: boolean
): ChecklistItem[] {
  return [
    {
      id: "chk-window",
      label: `Time outdoor errands for ${formatIsoTimeIst(data.safestWindow.startTimeIso)}–${formatIsoTimeIst(data.safestWindow.endTimeIso)}`,
      detail: `Lowest forecasted 2h NAQI (~${data.safestWindow.avgAqi}).`,
    },
    {
      id: "chk-mask",
      label: maskRecommended
        ? "Wear a snug N95 / FFP2 respirator outdoors"
        : "Keep an N95 mask handy near dusty corridors",
      detail: `Current CPCB NAQI is ${data.aqi} (${data.dominantPollutant.toUpperCase()} dominant).`,
    },
    {
      id: "chk-mop",
      label: "Wet-mop hard floors & avoid dry sweeping",
      detail: "Prevents settled indoor dust from re-entering breathing height.",
    },
    {
      id: "chk-commute",
      label: "Test Metro/Bus, Carpool, or WFH swap in What-If simulator",
      detail: `Combined protective routine cuts risk by -${data.ml.whatIfDeltas.combinedProtective.deltaPoints} pts.`,
    },
  ];
}

export function buildLocalGuidance(
  data: CalculateResponse,
  place: ResolvedPlace,
  conditions: CalculateConditions
): LocalGuidancePlan {
  const profile = extractProfile(conditions);
  const verdict = computeExposureVerdict(
    data.aqi,
    data.categoryCode,
    profile,
    data.ml.exposureScore
  );

  return {
    verdict,
    routines: buildRoutines(data, place, verdict.level),
    indoorSteps: buildIndoorSteps(data, place, Boolean(conditions.hasPurifier)),
    checklist: buildChecklist(data, verdict.maskRecommended),
  };
}
