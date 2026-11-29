/**
 * VayuRisk-ML Training Pipeline (Pure Node.js, Zero External ML APIs)
 *
 * Generates 2,400 CPCB/WHO-calibrated urban & semi-urban household exposure scenarios,
 * trains a standardized Ridge Regression model (lambda = 1.5) via normal equations
 * on an 80/20 split, and writes compact weights & metrics to src/data/risk-model.json (< 2 KB).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(ROOT_DIR, "src", "data", "risk-model.json");

function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalNoise(rng, stdDev) {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return z0 * stdDev;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

const COMMUTE_MODES = ["two_wheeler", "solo_car", "carpool", "metro_bus", "wfh"];
const PROFILES = ["children", "senior_respiratory", "commuter", "athlete_student"];

const FEATURE_NAMES = [
  "pm25Linear",
  "pm25Log",
  "pm10Linear",
  "pm10Log",
  "no2Linear",
  "outdoorHours",
  "peakSmogExposure",
  "commuteTwoWheeler",
  "commuteSoloCar",
  "commuteCarpool",
  "commuteMetroBus",
  "profileChildren",
  "profileSenior",
  "profileAthlete",
  "n95Flag",
  "n95PmInteraction",
  "hepaFlag",
  "hepaPmInteraction",
  "indoorMitigationFlag",
  "indoorMitigationPmInteraction",
];

function buildFeatures(sample) {
  const pm25Capped = clamp(sample.pm25, 0, 500);
  const pm10Capped = clamp(sample.pm10, 0, 600);
  const no2Capped = clamp(sample.no2, 0, 400);

  const pm25Linear = pm25Capped / 100;
  const pm25Log = Math.log1p(pm25Capped) / Math.log1p(500);
  const pm10Linear = pm10Capped / 100;
  const pm10Log = Math.log1p(pm10Capped) / Math.log1p(600);
  const no2Linear = no2Capped / 100;

  const outdoorHours = clamp(sample.outdoorHours, 0.2, 8);
  const peakSmogExposure = clamp(sample.peakSmogExposure, 0, 1);

  const commuteTwoWheeler = sample.commuteMode === "two_wheeler" ? 1 : 0;
  const commuteSoloCar = sample.commuteMode === "solo_car" ? 1 : 0;
  const commuteCarpool = sample.commuteMode === "carpool" ? 1 : 0;
  const commuteMetroBus = sample.commuteMode === "metro_bus" ? 1 : 0;

  const profileChildren = sample.profile === "children" ? 1 : 0;
  const profileSenior = sample.profile === "senior_respiratory" ? 1 : 0;
  const profileAthlete = sample.profile === "athlete_student" ? 1 : 0;

  const n95Flag = sample.wearsN95 ? 1 : 0;
  const outdoorFactor = clamp(
    (outdoorHours / 4) * (0.55 + 0.45 * (commuteTwoWheeler ? 1.2 : 0.7)),
    0.25,
    1.35
  );
  const n95PmInteraction = n95Flag * pm25Log * outdoorFactor;

  const hepaFlag = sample.hasHepa ? 1 : 0;
  const hepaPmInteraction = hepaFlag * pm25Log;

  const indoorMitigationFlag = sample.indoorMitigation ? 1 : 0;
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

function computeCalibratedRiskScore(sample, rng) {
  const pm25Log = Math.log1p(sample.pm25) / Math.log1p(500);
  const pm10Log = Math.log1p(sample.pm10) / Math.log1p(600);

  const pm25Burden = 28.0 * pm25Log + 6.8 * (sample.pm25 / 100);
  const pm10Burden = 8.0 * pm10Log + 1.8 * (sample.pm10 / 100);
  const no2Burden = 3.2 * (sample.no2 / 100);

  const commuteWeight =
    sample.commuteMode === "two_wheeler"
      ? 14.5
      : sample.commuteMode === "solo_car"
        ? 6.2
        : sample.commuteMode === "carpool"
          ? 4.6
          : sample.commuteMode === "metro_bus"
            ? 2.8
            : -4.0;

  const durationBurden = 2.6 * sample.outdoorHours + 8.5 * sample.peakSmogExposure;

  const vulnerabilityOffset =
    sample.profile === "senior_respiratory"
      ? 13.8
      : sample.profile === "children"
        ? 10.2
        : sample.profile === "athlete_student"
          ? 6.0
          : 1.2;

  const outdoorFactor = clamp(
    (sample.outdoorHours / 4) * (0.55 + 0.45 * (sample.commuteMode === "two_wheeler" ? 1.2 : 0.7)),
    0.25,
    1.35
  );
  const n95Benefit = sample.wearsN95 ? -(2.2 + 17.5 * pm25Log * outdoorFactor) : 0;
  const hepaBenefit = sample.hasHepa ? -(2.0 + 14.5 * pm25Log) : 0;
  const indoorMitigationBenefit = sample.indoorMitigation ? -(1.2 + 7.2 * pm25Log) : 0;

  const rawScore =
    4.5 +
    pm25Burden +
    pm10Burden +
    no2Burden +
    commuteWeight +
    durationBurden +
    vulnerabilityOffset +
    n95Benefit +
    hepaBenefit +
    indoorMitigationBenefit +
    normalNoise(rng, 1.85);

  return clamp(rawScore, 0, 100);
}

function generateDataset(count, seed) {
  const rng = createRng(seed);
  const rows = [];

  for (let i = 0; i < count; i++) {
    const regimeRoll = rng();
    let pm25;
    if (regimeRoll < 0.22) {
      pm25 = 8 + rng() * 27;
    } else if (regimeRoll < 0.5) {
      pm25 = 35 + rng() * 55;
    } else if (regimeRoll < 0.78) {
      pm25 = 90 + rng() * 100;
    } else {
      pm25 = 190 + rng() * 210;
    }

    const pm10 = clamp(pm25 * (1.35 + rng() * 0.75) + rng() * 18, 12, 560);
    const no2 = clamp(12 + pm25 * (0.24 + rng() * 0.22) + rng() * 14, 6, 220);

    const commuteMode = COMMUTE_MODES[Math.floor(rng() * COMMUTE_MODES.length)];
    const profile = PROFILES[Math.floor(rng() * PROFILES.length)];

    let outdoorHours =
      commuteMode === "wfh"
        ? 0.4 + rng() * 1.6
        : profile === "athlete_student"
          ? 1.5 + rng() * 3.5
          : 1.0 + rng() * 3.8;
    outdoorHours = Number(clamp(outdoorHours, 0.25, 6.5).toFixed(2));

    const peakSmogExposure = Number(rng().toFixed(3));
    const wearsN95 = rng() < (pm25 > 120 ? 0.48 : 0.22);
    const hasHepa = rng() < 0.34;
    const indoorMitigation = rng() < 0.45;

    const sample = {
      pm25,
      pm10,
      no2,
      outdoorHours,
      peakSmogExposure,
      commuteMode,
      profile,
      wearsN95,
      hasHepa,
      indoorMitigation,
    };

    rows.push({
      features: buildFeatures(sample),
      target: computeCalibratedRiskScore(sample, rng),
    });
  }

  return rows;
}

function solveLinearSystem(matrixA, vectorB) {
  const n = vectorB.length;
  const A = matrixA.map((row) => row.slice());
  const b = vectorB.slice();

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const candidate = Math.abs(A[row][col]);
      if (candidate > maxVal) {
        maxVal = candidate;
        maxRow = row;
      }
    }

    if (maxRow !== col) {
      [A[col], A[maxRow]] = [A[maxRow], A[col]];
      [b[col], b[maxRow]] = [b[maxRow], b[col]];
    }

    const pivot = A[col][col];
    if (Math.abs(pivot) < 1e-12) {
      throw new Error(`Singular matrix encountered at column ${col}`);
    }

    for (let row = col + 1; row < n; row++) {
      const factor = A[row][col] / pivot;
      if (factor === 0) continue;
      for (let k = col; k < n; k++) {
        A[row][k] -= factor * A[col][k];
      }
      b[row] -= factor * b[col];
    }
  }

  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = b[row];
    for (let k = row + 1; k < n; k++) {
      sum -= A[row][k] * x[k];
    }
    x[row] = sum / A[row][row];
  }
  return x;
}

function trainRidgeRegression(trainRows, lambda = 1.5) {
  const n = trainRows.length;
  const p = trainRows[0].features.length;

  const means = new Array(p).fill(0);
  let yMean = 0;

  for (const row of trainRows) {
    for (let j = 0; j < p; j++) {
      means[j] += row.features[j];
    }
    yMean += row.target;
  }
  for (let j = 0; j < p; j++) means[j] /= n;
  yMean /= n;

  const stds = new Array(p).fill(0);
  for (const row of trainRows) {
    for (let j = 0; j < p; j++) {
      const diff = row.features[j] - means[j];
      stds[j] += diff * diff;
    }
  }
  for (let j = 0; j < p; j++) {
    stds[j] = Math.sqrt(stds[j] / n) || 1;
  }

  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);

  for (const row of trainRows) {
    const z = new Array(p);
    for (let j = 0; j < p; j++) {
      z[j] = (row.features[j] - means[j]) / stds[j];
    }
    const yCentered = row.target - yMean;
    for (let i = 0; i < p; i++) {
      Xty[i] += z[i] * yCentered;
      for (let j = i; j < p; j++) {
        XtX[i][j] += z[i] * z[j];
      }
    }
  }

  for (let i = 0; i < p; i++) {
    for (let j = 0; j < i; j++) {
      XtX[i][j] = XtX[j][i];
    }
    XtX[i][i] += lambda;
  }

  const weights = solveLinearSystem(XtX, Xty);

  return {
    intercept: yMean,
    weights,
    means,
    stds,
    lambda,
  };
}

function predictRaw(model, features) {
  let score = model.intercept;
  for (let j = 0; j < features.length; j++) {
    const z = (features[j] - model.means[j]) / model.stds[j];
    score += model.weights[j] * z;
  }
  return clamp(score, 0, 100);
}

function evaluateModel(model, rows) {
  const n = rows.length;
  let ySum = 0;
  for (const r of rows) ySum += r.target;
  const yAvg = ySum / n;

  let ssRes = 0;
  let ssTot = 0;
  let absErrSum = 0;

  for (const r of rows) {
    const pred = predictRaw(model, r.features);
    const err = r.target - pred;
    ssRes += err * err;
    ssTot += (r.target - yAvg) * (r.target - yAvg);
    absErrSum += Math.abs(err);
  }

  return {
    r2: Number((1 - ssRes / ssTot).toFixed(4)),
    mae: Number((absErrSum / n).toFixed(3)),
    rmse: Number(Math.sqrt(ssRes / n).toFixed(3)),
  };
}

function roundArray(arr, digits = 4) {
  return arr.map((v) => Number(v.toFixed(digits)));
}

function main() {
  const TOTAL_SAMPLES = 2400;
  const TRAIN_RATIO = 0.8;
  const LAMBDA = 1.5;
  const SPLIT_INDEX = Math.floor(TOTAL_SAMPLES * TRAIN_RATIO);

  const dataset = generateDataset(TOTAL_SAMPLES, 20261129);
  const trainRows = dataset.slice(0, SPLIT_INDEX);
  const valRows = dataset.slice(SPLIT_INDEX);

  const model = trainRidgeRegression(trainRows, LAMBDA);
  const trainMetrics = evaluateModel(model, trainRows);
  const valMetrics = evaluateModel(model, valRows);

  const referenceSample = {
    pm25: 15,
    pm10: 30,
    no2: 20,
    outdoorHours: 1.0,
    peakSmogExposure: 0.0,
    commuteMode: "wfh",
    profile: "commuter",
    wearsN95: false,
    hasHepa: false,
    indoorMitigation: false,
  };

  // Compact schema keeps exported artifact strictly < 2 KB
  const artifact = {
    modelName: "VayuRisk-ML",
    algorithm: "Ridge Regression (L2)",
    version: "1.0.0",
    dataset: {
      totalScenarios: TOTAL_SAMPLES,
      trainScenarios: trainRows.length,
      validationScenarios: valRows.length,
      calibration: "CPCB NAQI & WHO PM2.5",
    },
    lambda: model.lambda,
    intercept: Number(model.intercept.toFixed(4)),
    featureNames: FEATURE_NAMES,
    means: roundArray(model.means, 4),
    stds: roundArray(model.stds, 4),
    weights: roundArray(model.weights, 4),
    referenceFeatures: roundArray(buildFeatures(referenceSample), 4),
    metrics: {
      train: trainMetrics,
      validation: valMetrics,
    },
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const jsonText = JSON.stringify(artifact);
  const sizeBytes = Buffer.byteLength(jsonText, "utf8");
  if (sizeBytes >= 2048) {
    throw new Error(`Model artifact exceeds 2 KB limit (${sizeBytes} bytes)`);
  }

  fs.writeFileSync(OUTPUT_PATH, jsonText, "utf8");
  console.log(
    `[VayuRisk-ML] Exported ${OUTPUT_PATH} (${sizeBytes} bytes / ${(sizeBytes / 1024).toFixed(2)} KB)`
  );
  console.log(
    `[VayuRisk-ML] Train R2=${trainMetrics.r2}, MAE=${trainMetrics.mae}, RMSE=${trainMetrics.rmse}`
  );
  console.log(
    `[VayuRisk-ML] Validation R2=${valMetrics.r2}, MAE=${valMetrics.mae}, RMSE=${valMetrics.rmse}`
  );
}

main();
