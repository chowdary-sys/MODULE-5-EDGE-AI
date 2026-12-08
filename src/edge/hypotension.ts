import {ModelEvalMetrics} from './types';

export type HypotensionStatus =
  | 'WARMING_UP'
  | 'STABLE'
  | 'RISK_NEXT_5_MIN'
  | 'HYPOTENSION_NOW';

export type BpModelType = 'logistic' | 'random_forest';

export interface BpReading {
  minute: number;
  patientId: string;
  sbp: number;
  dbp: number;
}

export interface BpFeatureVector {
  latest: number;
  mean: number;
  minimum: number;
  spread: number;
  slope: number;
  recentChange: number;
}

export interface BpProcessedPoint {
  minute: number;
  sbp: number;
  dbp: number;
  map: number;
  features: BpFeatureVector | null;
  logisticProb: number | null;
  rfProb: number | null;
  activeProb: number | null;
  status: HypotensionStatus;
}

export const MAP_HYPOTENSION_THRESHOLD = 65;
export const BP_WINDOW_SIZE = 10;

export function computeMap(sbp: number, dbp: number): number {
  return Number(((sbp + 2 * dbp) / 3).toFixed(2));
}

export function extractBpFeatures(mapWindow: number[]): BpFeatureVector {
  if (mapWindow.length === 0) {
    throw new Error('Cannot extract features from empty MAP window');
  }
  const n = mapWindow.length;
  const latest = mapWindow[n - 1];
  const sum = mapWindow.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const minimum = Math.min(...mapWindow);
  const maximum = Math.max(...mapWindow);
  const spread = maximum - minimum;

  // Ordinary least squares slope over x = 0..n-1
  const xMean = (n - 1) / 2;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xMean;
    num += dx * (mapWindow[i] - mean);
    den += dx * dx;
  }
  const slope = den > 0 ? num / den : 0;

  // Recent change over last 3 intervals (or earliest available)
  const lookbackIdx = Math.max(0, n - 4);
  const recentChange = latest - mapWindow[lookbackIdx];

  return {
    latest: Number(latest.toFixed(2)),
    mean: Number(mean.toFixed(2)),
    minimum: Number(minimum.toFixed(2)),
    spread: Number(spread.toFixed(2)),
    slope: Number(slope.toFixed(3)),
    recentChange: Number(recentChange.toFixed(2)),
  };
}

function sigmoid(z: number): number {
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}

function featureArray(f: BpFeatureVector): number[] {
  return [
    (f.latest - 75) / 10,
    (f.mean - 78) / 10,
    (f.minimum - 72) / 10,
    f.spread / 10,
    f.slope,
    f.recentChange / 5,
  ];
}

interface TrainedModels {
  logisticWeights: number[];
  logisticBias: number;
  trees: TreeNode[];
  logisticMetrics: ModelEvalMetrics;
  randomForestMetrics: ModelEvalMetrics;
}

interface TreeNode {
  featureIndex?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
  prob?: number;
}

interface LabeledSample {
  x: number[];
  y: number; // 1 if MAP drops < 65 in next 5 mins, 0 otherwise
}

function generateBpCohort(numPatients: number, seedOffset: number): LabeledSample[] {
  const samples: LabeledSample[] = [];
  for (let p = 0; p < numPatients; p++) {
    const isDropper = p % 2 === 1;
    const dropStart = 18 + ((p * 7 + seedOffset) % 14);
    const dropRate = 0.85 + ((p * 3 + seedOffset) % 5) * 0.22;
    const baseSbp = 116 + ((p * 11 + seedOffset) % 14);
    const baseDbp = 74 + ((p * 5 + seedOffset) % 8);
    const maps: number[] = [];

    for (let m = 0; m < 45; m++) {
      const noise = Math.sin((m + p * 3 + seedOffset) * 0.7) * 1.4;
      let sbp = baseSbp + noise;
      let dbp = baseDbp + noise * 0.65;
      if (isDropper && m >= dropStart) {
        const dt = m - dropStart;
        sbp -= dt * dropRate * 1.35;
        dbp -= dt * dropRate * 0.88;
      }
      maps.push(computeMap(sbp, dbp));
    }

    for (let t = BP_WINDOW_SIZE - 1; t < maps.length - 5; t++) {
      const currentMap = maps[t];
      if (currentMap < MAP_HYPOTENSION_THRESHOLD) {
        continue; // Already hypotensive; prediction target is future 5 min risk
      }
      const win = maps.slice(t - BP_WINDOW_SIZE + 1, t + 1);
      const feat = extractBpFeatures(win);
      const futureMin = Math.min(...maps.slice(t + 1, t + 6));
      samples.push({
        x: featureArray(feat),
        y: futureMin < MAP_HYPOTENSION_THRESHOLD ? 1 : 0,
      });
    }
  }
  return samples;
}

function trainLogisticRegression(samples: LabeledSample[]): {weights: number[]; bias: number} {
  const numFeatures = samples[0].x.length;
  const weights = new Array(numFeatures).fill(0);
  let bias = 0;
  const lr = 0.18;
  const reg = 0.01;
  const epochs = 180;

  for (let e = 0; e < epochs; e++) {
    const gradW = new Array(numFeatures).fill(0);
    let gradB = 0;
    for (const s of samples) {
      let z = bias;
      for (let j = 0; j < numFeatures; j++) {
        z += weights[j] * s.x[j];
      }
      const pred = sigmoid(z);
      const err = pred - s.y;
      gradB += err;
      for (let j = 0; j < numFeatures; j++) {
        gradW[j] += err * s.x[j];
      }
    }
    const n = samples.length;
    bias -= lr * (gradB / n);
    for (let j = 0; j < numFeatures; j++) {
      weights[j] -= lr * (gradW[j] / n + reg * weights[j]);
    }
  }

  return {weights, bias};
}

function predictLogistic(x: number[], weights: number[], bias: number): number {
  let z = bias;
  for (let j = 0; j < weights.length; j++) {
    z += weights[j] * x[j];
  }
  return sigmoid(z);
}

function giniImpurity(samples: LabeledSample[]): number {
  if (samples.length === 0) return 0;
  let ones = 0;
  for (const s of samples) {
    ones += s.y;
  }
  const p = ones / samples.length;
  return 2 * p * (1 - p);
}

function buildTree(
  samples: LabeledSample[],
  depth: number,
  maxDepth: number,
  seed: number
): TreeNode {
  const ones = samples.reduce((a, s) => a + s.y, 0);
  const prob = samples.length > 0 ? ones / samples.length : 0;
  if (depth >= maxDepth || samples.length < 12 || ones === 0 || ones === samples.length) {
    return {prob};
  }

  const numFeatures = samples[0].x.length;
  // Subsample 4 features per split deterministically
  const candidateFeatures: number[] = [];
  for (let k = 0; k < 4; k++) {
    candidateFeatures.push((seed + depth * 5 + k * 2) % numFeatures);
  }

  let bestGain = 0;
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLeft: LabeledSample[] = [];
  let bestRight: LabeledSample[] = [];
  const parentImpurity = giniImpurity(samples);

  for (const fIdx of candidateFeatures) {
    const vals = samples.map((s) => s.x[fIdx]).sort((a, b) => a - b);
    const step = Math.max(1, Math.floor(vals.length / 8));
    for (let i = step; i < vals.length - step; i += step) {
      const thresh = vals[i];
      const left: LabeledSample[] = [];
      const right: LabeledSample[] = [];
      for (const s of samples) {
        if (s.x[fIdx] <= thresh) left.push(s);
        else right.push(s);
      }
      if (left.length < 4 || right.length < 4) continue;
      const weightedImpurity =
        (left.length / samples.length) * giniImpurity(left) +
        (right.length / samples.length) * giniImpurity(right);
      const gain = parentImpurity - weightedImpurity;
      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = fIdx;
        bestThreshold = thresh;
        bestLeft = left;
        bestRight = right;
      }
    }
  }

  if (bestFeature === -1 || bestGain <= 0.002) {
    return {prob};
  }

  return {
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildTree(bestLeft, depth + 1, maxDepth, seed + 13),
    right: buildTree(bestRight, depth + 1, maxDepth, seed + 29),
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  if (node.prob !== undefined) return node.prob;
  if (x[node.featureIndex!] <= node.threshold!) {
    return predictTree(node.left!, x);
  }
  return predictTree(node.right!, x);
}

function trainRandomForest(samples: LabeledSample[], numTrees: number = 25): TreeNode[] {
  const trees: TreeNode[] = [];
  for (let t = 0; t < numTrees; t++) {
    const bootstrap: LabeledSample[] = [];
    for (let i = 0; i < samples.length; i++) {
      const idx = (i * 17 + t * 31) % samples.length;
      bootstrap.push(samples[idx]);
    }
    trees.push(buildTree(bootstrap, 0, 4, t * 7 + 3));
  }
  return trees;
}

function predictForest(trees: TreeNode[], x: number[]): number {
  let sum = 0;
  for (const tree of trees) {
    sum += predictTree(tree, x);
  }
  return sum / trees.length;
}

export function computePrAuc(probs: number[], labels: number[]): number {
  const paired = probs.map((p, i) => ({p, y: labels[i]})).sort((a, b) => b.p - a.p);
  const totalPositives = labels.reduce((a, y) => a + y, 0);
  if (totalPositives === 0) return 0;

  let tp = 0;
  let fp = 0;
  let prevRecall = 0;
  let auc = 0;

  for (const item of paired) {
    if (item.y === 1) tp += 1;
    else fp += 1;
    const recall = tp / totalPositives;
    const precision = tp / (tp + fp);
    auc += (recall - prevRecall) * precision;
    prevRecall = recall;
  }
  return Number(auc.toFixed(3));
}

function evaluateClassifier(
  modelName: string,
  testSamples: LabeledSample[],
  predictFn: (x: number[]) => number
): ModelEvalMetrics {
  const t0 = performance.now();
  const probs = testSamples.map((s) => predictFn(s.x));
  const elapsedMs = performance.now() - t0;

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  const threshold = 0.5;

  for (let i = 0; i < testSamples.length; i++) {
    const pred = probs[i] >= threshold ? 1 : 0;
    const actual = testSamples[i].y;
    if (pred === 1 && actual === 1) tp++;
    else if (pred === 1 && actual === 0) fp++;
    else if (pred === 0 && actual === 1) fn++;
    else tn++;
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const accuracy = (tp + tn) / testSamples.length;
  const prAuc = computePrAuc(
    probs,
    testSamples.map((s) => s.y)
  );

  return {
    modelName,
    precision: Number(precision.toFixed(3)),
    recall: Number(recall.toFixed(3)),
    prAuc,
    accuracy: Number(accuracy.toFixed(3)),
    inferenceMs: Number((elapsedMs / Math.max(1, testSamples.length)).toFixed(4)),
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
  };
}

let cachedModels: TrainedModels | null = null;

export function getTrainedBpModels(): TrainedModels {
  if (cachedModels) return cachedModels;

  const trainSamples = generateBpCohort(44, 1);
  const testSamples = generateBpCohort(28, 97);

  const {weights, bias} = trainLogisticRegression(trainSamples);
  const trees = trainRandomForest(trainSamples, 25);

  const logisticMetrics = evaluateClassifier('Logistic Regression', testSamples, (x) =>
    predictLogistic(x, weights, bias)
  );
  const randomForestMetrics = evaluateClassifier('Random Forest (25 trees)', testSamples, (x) =>
    predictForest(trees, x)
  );

  cachedModels = {
    logisticWeights: weights,
    logisticBias: bias,
    trees,
    logisticMetrics,
    randomForestMetrics,
  };
  return cachedModels;
}

export function processBpStream(
  readings: BpReading[],
  modelType: BpModelType = 'logistic'
): BpProcessedPoint[] {
  const models = getTrainedBpModels();
  const mapWindow: number[] = [];
  const results: BpProcessedPoint[] = [];

  for (const r of readings) {
    const map = computeMap(r.sbp, r.dbp);
    mapWindow.push(map);
    if (mapWindow.length > BP_WINDOW_SIZE) {
      mapWindow.shift();
    }

    if (map < MAP_HYPOTENSION_THRESHOLD) {
      const features = mapWindow.length >= BP_WINDOW_SIZE ? extractBpFeatures(mapWindow) : null;
      const x = features ? featureArray(features) : null;
      const logisticProb = x
        ? Number(predictLogistic(x, models.logisticWeights, models.logisticBias).toFixed(3))
        : null;
      const rfProb = x ? Number(predictForest(models.trees, x).toFixed(3)) : null;
      results.push({
        minute: r.minute,
        sbp: r.sbp,
        dbp: r.dbp,
        map,
        features,
        logisticProb,
        rfProb,
        activeProb: modelType === 'logistic' ? logisticProb : rfProb,
        status: 'HYPOTENSION_NOW',
      });
      continue;
    }

    if (mapWindow.length < BP_WINDOW_SIZE) {
      results.push({
        minute: r.minute,
        sbp: r.sbp,
        dbp: r.dbp,
        map,
        features: null,
        logisticProb: null,
        rfProb: null,
        activeProb: null,
        status: 'WARMING_UP',
      });
      continue;
    }

    const features = extractBpFeatures(mapWindow);
    const x = featureArray(features);
    const logisticProb = Number(
      predictLogistic(x, models.logisticWeights, models.logisticBias).toFixed(3)
    );
    const rfProb = Number(predictForest(models.trees, x).toFixed(3));
    const activeProb = modelType === 'logistic' ? logisticProb : rfProb;

    const status: HypotensionStatus =
      activeProb >= 0.5 ? 'RISK_NEXT_5_MIN' : 'STABLE';

    results.push({
      minute: r.minute,
      sbp: r.sbp,
      dbp: r.dbp,
      map,
      features,
      logisticProb,
      rfProb,
      activeProb,
      status,
    });
  }

  return results;
}

export function generateBpScenario(
  scenario: 'hypotensive_drop' | 'stable_recovery' = 'hypotensive_drop',
  minutes: number = 45,
  patientId: string = 'P001'
): BpReading[] {
  const readings: BpReading[] = [];
  for (let m = 1; m <= minutes; m++) {
    const jitter = Math.sin(m * 0.65) * 1.6 + Math.cos(m * 0.25) * 0.9;
    let sbp = 122 + jitter;
    let dbp = 78 + jitter * 0.6;

    if (scenario === 'hypotensive_drop' && m >= 16) {
      const dt = m - 16;
      sbp = Math.max(76, 122 - dt * 1.75 + jitter);
      dbp = Math.max(46, 78 - dt * 1.15 + jitter * 0.6);
    } else if (scenario === 'stable_recovery') {
      sbp = 118 + Math.sin(m * 0.3) * 2.5;
      dbp = 76 + Math.cos(m * 0.3) * 1.5;
    }

    readings.push({
      minute: m,
      patientId,
      sbp: Number(sbp.toFixed(1)),
      dbp: Number(dbp.toFixed(1)),
    });
  }
  return readings;
}
