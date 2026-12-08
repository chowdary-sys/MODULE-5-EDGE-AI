export type ArdsStatus =
  | 'POOR_SIGNAL'
  | 'WARMING_UP'
  | 'NORMAL'
  | 'MILD_RANGE'
  | 'MODERATE_RANGE'
  | 'SEVERE_RANGE';

export interface OximeterReading {
  step: number;
  timestampSec: number;
  patientId: string;
  spo2: number;
  fio2: number;
  perfusionIndex: number;
}

export interface OximeterProcessedPoint {
  step: number;
  timestampSec: number;
  rawSpo2: number;
  fio2: number;
  perfusionIndex: number;
  isGoodSignal: boolean;
  goodWindowCount: number;
  smoothedSpo2: number | null;
  sfRatio: number | null;
  status: ArdsStatus;
  alertTriggered: boolean;
}

export interface WindowComparisonRow {
  windowSize: number;
  firstAlertStep: number | null;
  firstTrueDeclineAlertStep: number | null;
  falseAlertsDuringBaseline: number;
  detectionDelaySec: number | null;
  peakSeverity: ArdsStatus;
}

export const PERFUSION_INDEX_MIN = 0.5;
export const SF_CHECK_MAX_SPO2 = 97;
export const SF_MILD_THRESHOLD = 315;
export const SF_MODERATE_THRESHOLD = 235;
export const SF_SEVERE_THRESHOLD = 148;

export function computeMedian(values: number[]): number {
  if (values.length === 0) {
    throw new Error('Cannot compute median of empty array');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function classifySfRatio(sfRatio: number, spo2: number): ArdsStatus {
  if (spo2 > SF_CHECK_MAX_SPO2 || sfRatio > SF_MILD_THRESHOLD) {
    return 'NORMAL';
  }
  if (sfRatio <= SF_SEVERE_THRESHOLD) {
    return 'SEVERE_RANGE';
  }
  if (sfRatio <= SF_MODERATE_THRESHOLD) {
    return 'MODERATE_RANGE';
  }
  return 'MILD_RANGE';
}

export function processOximeterStream(
  readings: OximeterReading[],
  windowSize: number = 30,
  piThreshold: number = PERFUSION_INDEX_MIN
): OximeterProcessedPoint[] {
  const goodSpo2Buffer: number[] = [];
  const results: OximeterProcessedPoint[] = [];

  for (const r of readings) {
    const isGoodSignal = r.perfusionIndex >= piThreshold;
    if (!isGoodSignal) {
      results.push({
        step: r.step,
        timestampSec: r.timestampSec,
        rawSpo2: r.spo2,
        fio2: r.fio2,
        perfusionIndex: r.perfusionIndex,
        isGoodSignal: false,
        goodWindowCount: goodSpo2Buffer.length,
        smoothedSpo2:
          goodSpo2Buffer.length >= windowSize ? computeMedian(goodSpo2Buffer) : null,
        sfRatio: null,
        status: 'POOR_SIGNAL',
        alertTriggered: false,
      });
      continue;
    }

    goodSpo2Buffer.push(r.spo2);
    if (goodSpo2Buffer.length > windowSize) {
      goodSpo2Buffer.shift();
    }

    if (goodSpo2Buffer.length < windowSize) {
      results.push({
        step: r.step,
        timestampSec: r.timestampSec,
        rawSpo2: r.spo2,
        fio2: r.fio2,
        perfusionIndex: r.perfusionIndex,
        isGoodSignal: true,
        goodWindowCount: goodSpo2Buffer.length,
        smoothedSpo2: null,
        sfRatio: null,
        status: 'WARMING_UP',
        alertTriggered: false,
      });
      continue;
    }

    const smoothedSpo2 = Number(computeMedian(goodSpo2Buffer).toFixed(2));
    const sfRatio = Number((smoothedSpo2 / r.fio2).toFixed(1));
    const status = classifySfRatio(sfRatio, smoothedSpo2);
    const alertTriggered =
      status === 'MILD_RANGE' ||
      status === 'MODERATE_RANGE' ||
      status === 'SEVERE_RANGE';

    results.push({
      step: r.step,
      timestampSec: r.timestampSec,
      rawSpo2: r.spo2,
      fio2: r.fio2,
      perfusionIndex: r.perfusionIndex,
      isGoodSignal: true,
      goodWindowCount: goodSpo2Buffer.length,
      smoothedSpo2,
      sfRatio,
      status,
      alertTriggered,
    });
  }

  return results;
}

/**
 * Deterministic physiological stream simulating a patient on 40% FiO2
 * whose SpO2 stays near baseline (with brief motion/transient dips) before
 * steadily declining into ARDS mild, moderate, and severe S/F ranges.
 */
export function generateOximeterScenario(
  totalSteps: number = 140,
  fio2: number = 0.4,
  patientId: string = 'P001'
): OximeterReading[] {
  const readings: OximeterReading[] = [];
  // Decline begins meaningfully at step 62
  for (let step = 1; step <= totalSteps; step++) {
    const wave = Math.sin(step * 0.45) * 0.35 + Math.cos(step * 0.19) * 0.25;
    let perfusionIndex = 1.45 + Math.sin(step * 0.33) * 0.25;

    // Periodic motion / poor perfusion artifacts
    if (step === 14 || step === 29 || step === 47 || step === 76 || step === 104) {
      perfusionIndex = 0.24;
    }

    let baseSpo2: number;
    if (step <= 60) {
      baseSpo2 = 98.4 + wave;
      // Transient 2-second breath-hold / artifact dip while still stable overall
      if (step >= 35 && step <= 37) {
        baseSpo2 = 94.2;
      }
    } else {
      // Gradual decline from 98% down to ~57% (S/F from 245 down toward 142)
      const elapsed = step - 60;
      baseSpo2 = Math.max(56, 98.0 - elapsed * 0.52 + wave);
    }

    // If poor signal, sensor also emits noisy SpO2 drop
    if (perfusionIndex < PERFUSION_INDEX_MIN) {
      baseSpo2 = Math.max(50, baseSpo2 - 14);
    }

    readings.push({
      step,
      timestampSec: step,
      patientId,
      spo2: Number(Math.min(100, Math.max(45, baseSpo2)).toFixed(1)),
      fio2,
      perfusionIndex: Number(perfusionIndex.toFixed(2)),
    });
  }
  return readings;
}

export function compareOximeterWindows(
  readings: OximeterReading[],
  windows: number[] = [5, 30, 60]
): WindowComparisonRow[] {
  const clinicalOnsetStep = 62;
  const severityRank: Record<ArdsStatus, number> = {
    POOR_SIGNAL: 0,
    WARMING_UP: 0,
    NORMAL: 1,
    MILD_RANGE: 2,
    MODERATE_RANGE: 3,
    SEVERE_RANGE: 4,
  };

  return windows.map((windowSize) => {
    const processed = processOximeterStream(readings, windowSize);
    let firstAlertStep: number | null = null;
    let firstTrueDeclineAlertStep: number | null = null;
    let falseAlertsDuringBaseline = 0;
    let peakSeverity: ArdsStatus = 'NORMAL';

    for (const p of processed) {
      if (severityRank[p.status] > severityRank[peakSeverity]) {
        peakSeverity = p.status;
      }
      if (p.alertTriggered) {
        if (firstAlertStep === null) {
          firstAlertStep = p.step;
        }
        if (p.step < clinicalOnsetStep) {
          falseAlertsDuringBaseline += 1;
        } else if (firstTrueDeclineAlertStep === null) {
          firstTrueDeclineAlertStep = p.step;
        }
      }
    }

    return {
      windowSize,
      firstAlertStep,
      firstTrueDeclineAlertStep,
      falseAlertsDuringBaseline,
      detectionDelaySec:
        firstTrueDeclineAlertStep !== null
          ? Math.max(0, firstTrueDeclineAlertStep - clinicalOnsetStep)
          : null,
      peakSeverity,
    };
  });
}
