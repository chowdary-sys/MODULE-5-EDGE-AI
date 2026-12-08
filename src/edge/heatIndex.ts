export type HeatRiskLevel =
  | 'NORMAL'
  | 'CAUTION'
  | 'EXTREME_CAUTION'
  | 'DANGER'
  | 'EXTREME_DANGER';

export interface ScaleReading {
  step: number;
  patientId: string;
  weightKg: number;
  baselineWeightKg: number;
  bodyWaterPct: number;
  bmi: number;
  tempC: number;
  humidityPct: number;
}

export interface ScaleProcessedPoint {
  step: number;
  patientId: string;
  weightKg: number;
  weightLossPct: number;
  bodyWaterPct: number;
  bmi: number;
  tempC: number;
  tempF: number;
  humidityPct: number;
  heatIndexF: number;
  heatIndexC: number;
  baseCategory: HeatRiskLevel;
  personalRiskTriggers: string[];
  finalStatus: HeatRiskLevel;
  alertTriggered: boolean;
}

export interface HumiditySweepPoint {
  humidityPct: number;
  tempC: number;
  heatIndexF: number;
  heatIndexC: number;
  category: HeatRiskLevel;
}

const HEAT_LEVELS: HeatRiskLevel[] = [
  'NORMAL',
  'CAUTION',
  'EXTREME_CAUTION',
  'DANGER',
  'EXTREME_DANGER',
];

export function celsiusToFahrenheit(c: number): number {
  return (c * 9) / 5 + 32;
}

export function fahrenheitToCelsius(f: number): number {
  return ((f - 32) * 5) / 9;
}

/**
 * Exact US National Weather Service (NWS) Heat Index algorithm in °F
 * using Steadman's simplified formula below 80°F and the full Rothfusz
 * regression with low/high relative humidity adjustments above 80°F.
 */
export function computeNwsHeatIndexF(tempF: number, rh: number): number {
  const T = tempF;
  const R = Math.max(0, Math.min(100, rh));

  // Steadman simple formula first
  const simpleHi = 0.5 * (T + 61.0 + (T - 68.0) * 1.2 + R * 0.094);
  if ((simpleHi + T) / 2 < 80) {
    return Number(simpleHi.toFixed(2));
  }

  // Full Rothfusz regression
  let hi =
    -42.379 +
    2.04901523 * T +
    10.14333127 * R -
    0.22475541 * T * R -
    0.00683783 * T * T -
    0.05481717 * R * R +
    0.00122874 * T * T * R +
    0.00085282 * T * R * R -
    0.00000199 * T * T * R * R;

  if (R < 13 && T >= 80 && T <= 112) {
    const adj = ((13 - R) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
    hi -= adj;
  } else if (R > 85 && T >= 80 && T <= 87) {
    const adj = ((R - 85) / 10) * ((87 - T) / 5);
    hi += adj;
  }

  return Number(hi.toFixed(2));
}

export function classifyHeatIndexF(heatIndexF: number): HeatRiskLevel {
  if (heatIndexF >= 125) return 'EXTREME_DANGER';
  if (heatIndexF >= 103) return 'DANGER';
  if (heatIndexF >= 90) return 'EXTREME_CAUTION';
  if (heatIndexF >= 80) return 'CAUTION';
  return 'NORMAL';
}

export function escalateHeatRisk(
  baseCategory: HeatRiskLevel,
  hasPersonalRisk: boolean
): HeatRiskLevel {
  if (!hasPersonalRisk) return baseCategory;
  const idx = HEAT_LEVELS.indexOf(baseCategory);
  const nextIdx = Math.min(HEAT_LEVELS.length - 1, idx + 1);
  return HEAT_LEVELS[nextIdx];
}

export function processScaleReading(reading: ScaleReading): ScaleProcessedPoint {
  const tempF = Number(celsiusToFahrenheit(reading.tempC).toFixed(2));
  const heatIndexF = computeNwsHeatIndexF(tempF, reading.humidityPct);
  const heatIndexC = Number(fahrenheitToCelsius(heatIndexF).toFixed(2));
  const baseCategory = classifyHeatIndexF(heatIndexF);

  const weightLossPct = Number(
    (
      ((reading.baselineWeightKg - reading.weightKg) / reading.baselineWeightKg) *
      100
    ).toFixed(2)
  );

  const personalRiskTriggers: string[] = [];
  if (weightLossPct >= 2.0) {
    personalRiskTriggers.push(`Weight loss ${weightLossPct.toFixed(1)}% (>= 2%)`);
  }
  if (reading.bodyWaterPct < 50.0) {
    personalRiskTriggers.push(`Body water ${reading.bodyWaterPct.toFixed(1)}% (< 50%)`);
  }
  if (reading.bmi >= 30.0) {
    personalRiskTriggers.push(`BMI ${reading.bmi.toFixed(1)} (>= 30)`);
  }

  const finalStatus = escalateHeatRisk(baseCategory, personalRiskTriggers.length > 0);
  const alertTriggered =
    finalStatus === 'EXTREME_CAUTION' ||
    finalStatus === 'DANGER' ||
    finalStatus === 'EXTREME_DANGER';

  return {
    step: reading.step,
    patientId: reading.patientId,
    weightKg: Number(reading.weightKg.toFixed(2)),
    weightLossPct,
    bodyWaterPct: Number(reading.bodyWaterPct.toFixed(1)),
    bmi: Number(reading.bmi.toFixed(1)),
    tempC: Number(reading.tempC.toFixed(1)),
    tempF,
    humidityPct: Number(reading.humidityPct.toFixed(1)),
    heatIndexF,
    heatIndexC,
    baseCategory,
    personalRiskTriggers,
    finalStatus,
    alertTriggered,
  };
}

export function generateScaleScenario(
  patientId: 'P001' | 'P002',
  totalSteps: number = 40,
  customOverrides?: {bodyWaterPct?: number; bmi?: number; baselineWeightKg?: number}
): ScaleReading[] {
  const isP2 = patientId === 'P002';
  const baselineWeightKg = customOverrides?.baselineWeightKg ?? (isP2 ? 88.0 : 70.0);
  const startWater = customOverrides?.bodyWaterPct ?? (isP2 ? 48.2 : 57.5);
  const bmi = customOverrides?.bmi ?? (isP2 ? 31.4 : 23.1);

  const readings: ScaleReading[] = [];
  for (let step = 1; step <= totalSteps; step++) {
    const progress = (step - 1) / Math.max(1, totalSteps - 1);
    // Warming room from 27.5 °C to 38.5 °C and rising humidity 48% -> 76%
    const tempC = 27.5 + progress * 11.0;
    const humidityPct = 48.0 + progress * 28.0;

    // Gradual fluid loss (sweating) up to ~2.7% for P002, ~2.2% for P001
    const maxLossFraction = isP2 ? 0.027 : 0.022;
    const weightKg = baselineWeightKg * (1 - progress * maxLossFraction);
    const bodyWaterPct = startWater - progress * 2.4;

    readings.push({
      step,
      patientId,
      weightKg: Number(weightKg.toFixed(2)),
      baselineWeightKg,
      bodyWaterPct: Number(bodyWaterPct.toFixed(1)),
      bmi,
      tempC: Number(tempC.toFixed(1)),
      humidityPct: Number(humidityPct.toFixed(1)),
    });
  }
  return readings;
}

export function computeHumiditySweepAt32C(): HumiditySweepPoint[] {
  const tempC = 32;
  const tempF = celsiusToFahrenheit(tempC);
  const points: HumiditySweepPoint[] = [];
  for (let rh = 15; rh <= 95; rh += 5) {
    const heatIndexF = computeNwsHeatIndexF(tempF, rh);
    const heatIndexC = Number(fahrenheitToCelsius(heatIndexF).toFixed(2));
    points.push({
      humidityPct: rh,
      tempC,
      heatIndexF,
      heatIndexC,
      category: classifyHeatIndexF(heatIndexF),
    });
  }
  return points;
}
