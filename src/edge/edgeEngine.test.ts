import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySfRatio,
  compareOximeterWindows,
  computeMedian,
  generateOximeterScenario,
  processOximeterStream,
} from './ards';
import {
  computeMap,
  extractBpFeatures,
  generateBpScenario,
  getTrainedBpModels,
  processBpStream,
} from './hypotension';
import {
  classifyHeatIndexF,
  computeHumiditySweepAt32C,
  computeNwsHeatIndexF,
  processScaleReading,
} from './heatIndex';
import {
  createPaillierKeyPair,
  decryptAesGcm,
  encryptAesGcm,
  flipOneByteInHex,
  generateAes256Key,
  paillierDecrypt,
  paillierEncrypt,
  paillierHomomorphicAdd,
  pseudonymizePatientId,
} from './security';

test('Case Study I: ARDS S/F classification and signal filtering', () => {
  assert.equal(computeMedian([94, 96, 95]), 95);
  assert.equal(computeMedian([94, 96, 98, 92]), 95);

  assert.equal(classifySfRatio(240, 96), 'MILD_RANGE');
  assert.equal(classifySfRatio(200, 80), 'MODERATE_RANGE');
  assert.equal(classifySfRatio(145, 58), 'SEVERE_RANGE');
  assert.equal(classifySfRatio(245, 98), 'NORMAL'); // SpO2 > 97% not checked for ARDS

  const readings = generateOximeterScenario(140, 0.4, 'P001');
  const processed = processOximeterStream(readings, 30);
  assert.equal(processed.length, 140);
  assert.equal(processed[0].status, 'WARMING_UP');
  assert.equal(processed[13].status, 'POOR_SIGNAL'); // step 14 has PI < 0.5
  assert.ok(processed.some((p) => p.status === 'MILD_RANGE'));
  assert.ok(processed.some((p) => p.status === 'MODERATE_RANGE'));

  const comparisons = compareOximeterWindows(readings, [5, 30, 60]);
  assert.equal(comparisons.length, 3);
  const w5 = comparisons.find((c) => c.windowSize === 5)!;
  const w30 = comparisons.find((c) => c.windowSize === 30)!;
  const w60 = comparisons.find((c) => c.windowSize === 60)!;
  assert.ok(w5.falseAlertsDuringBaseline >= w30.falseAlertsDuringBaseline);
  assert.ok((w60.detectionDelaySec ?? 999) >= (w30.detectionDelaySec ?? 0));
});

test('Case Study II: MAP computation, feature extraction, and Logistic vs Random Forest evaluation', () => {
  assert.equal(computeMap(120, 75), 90);
  const feat = extractBpFeatures([90, 88, 86, 84, 82, 80, 78, 76, 74, 72]);
  assert.equal(feat.latest, 72);
  assert.equal(feat.minimum, 72);
  assert.equal(feat.spread, 18);
  assert.equal(feat.slope, -2);

  const models = getTrainedBpModels();
  assert.ok(models.logisticMetrics.prAuc > 0.7);
  assert.ok(models.randomForestMetrics.prAuc > 0.7);

  const dropScenario = generateBpScenario('hypotensive_drop', 45, 'P001');
  const results = processBpStream(dropScenario, 'logistic');
  assert.ok(results.some((r) => r.status === 'RISK_NEXT_5_MIN'));
  assert.ok(results.some((r) => r.status === 'HYPOTENSION_NOW'));

  const stableScenario = generateBpScenario('stable_recovery', 45, 'P002');
  const stableResults = processBpStream(stableScenario, 'logistic');
  assert.equal(
    stableResults.some((r) => r.status === 'HYPOTENSION_NOW'),
    false
  );
});

test('Case Study III: NWS Heat Index, personal risk escalation, and 32C humidity sweep', () => {
  const hi = computeNwsHeatIndexF(95, 65);
  assert.ok(hi > 110 && hi < 130);
  assert.equal(classifyHeatIndexF(85), 'CAUTION');
  assert.equal(classifyHeatIndexF(95), 'EXTREME_CAUTION');
  assert.equal(classifyHeatIndexF(110), 'DANGER');
  assert.equal(classifyHeatIndexF(128), 'EXTREME_DANGER');

  const p1 = processScaleReading({
    step: 1,
    patientId: 'P001',
    weightKg: 70,
    baselineWeightKg: 70,
    bodyWaterPct: 56,
    bmi: 23,
    tempC: 30,
    humidityPct: 55,
  });
  const p2 = processScaleReading({
    step: 1,
    patientId: 'P002',
    weightKg: 86,
    baselineWeightKg: 88, // 2.27% loss >= 2%
    bodyWaterPct: 48, // < 50%
    bmi: 31, // >= 30
    tempC: 30,
    humidityPct: 55,
  });
  assert.equal(p1.personalRiskTriggers.length, 0);
  assert.equal(p2.personalRiskTriggers.length, 3);
  assert.notEqual(p1.finalStatus, p2.finalStatus);

  const sweep = computeHumiditySweepAt32C();
  assert.ok(sweep.length >= 15);
  assert.ok(sweep[sweep.length - 1].heatIndexF > sweep[0].heatIndexF);
});

test('Storage Security: Pseudonymization, AES-256-GCM InvalidTag tamper check, and Paillier sum', async () => {
  const pid = await pseudonymizePatientId('P001');
  assert.ok(pid.startsWith('PID-'));
  assert.equal(pid.includes('P001'), false);

  const aesKey = await generateAes256Key();
  const payload = {patient: pid, spo2: 92, sfRatio: 230};
  const {ivHex, ciphertextHex} = await encryptAesGcm(aesKey, payload);
  const decrypted = await decryptAesGcm(aesKey, ivHex, ciphertextHex);
  assert.deepEqual(JSON.parse(decrypted), payload);

  const tampered = flipOneByteInHex(ciphertextHex, 3);
  await assert.rejects(
    async () => decryptAesGcm(aesKey, ivHex, tampered),
    /InvalidTag/
  );

  const kp = createPaillierKeyPair();
  const values = [98, 95, 92, 91];
  let encSum = paillierEncrypt(kp.publicKey, values[0], 12345n);
  for (let i = 1; i < values.length; i++) {
    const c = paillierEncrypt(kp.publicKey, values[i], BigInt(20000 + i * 77));
    encSum = paillierHomomorphicAdd(kp.publicKey, encSum, c);
  }
  const decryptedSum = paillierDecrypt(kp.publicKey, kp.privateKey, encSum);
  assert.equal(decryptedSum, 376);
  assert.equal(decryptedSum / values.length, 94);
});
