import React, {useEffect, useMemo, useState} from 'react';
import {Pause, Play, RotateCcw, SkipForward} from 'lucide-react';
import {
  BpModelType,
  generateBpScenario,
  getTrainedBpModels,
  HypotensionStatus,
  MAP_HYPOTENSION_THRESHOLD,
  processBpStream,
} from '../edge/hypotension';
import {CaseStudyEvidence, MqttPipelineEvent} from '../edge/types';
import {TimeSeriesChart} from './SvgCharts';
import {MqttPipelineTray} from './MqttPipelineTray';

interface CaseStudyBPProps {
  onRecordEvent: (ev: Omit<MqttPipelineEvent, 'id' | 'timestamp'>) => void;
  onUpdateEvidence: (patch: Partial<CaseStudyEvidence>) => void;
}

function formatBpStatus(status: HypotensionStatus): {
  glyph: string;
  colorClass: string;
  severity: 'normal' | 'warning' | 'critical';
} {
  switch (status) {
    case 'HYPOTENSION_NOW':
      return {glyph: '✖', colorClass: 'text-red-700', severity: 'critical'};
    case 'RISK_NEXT_5_MIN':
      return {glyph: '▲', colorClass: 'text-amber-700', severity: 'warning'};
    case 'WARMING_UP':
      return {glyph: '○', colorClass: 'text-slate-600', severity: 'normal'};
    default:
      return {glyph: '●', colorClass: 'text-emerald-700', severity: 'normal'};
  }
}

export const CaseStudyBP: React.FC<CaseStudyBPProps> = ({
  onRecordEvent,
  onUpdateEvidence,
}) => {
  const [scenarioType, setScenarioType] = useState<'hypotensive_drop' | 'stable_recovery'>(
    'hypotensive_drop'
  );
  const [modelType, setModelType] = useState<BpModelType>('logistic');
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(3);
  const [currentMinute, setCurrentMinute] = useState<number>(24);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [pipelineEvents, setPipelineEvents] = useState<MqttPipelineEvent[]>([]);

  const trainedModels = useMemo(() => getTrainedBpModels(), []);

  const readings = useMemo(
    () =>
      generateBpScenario(
        scenarioType,
        45,
        scenarioType === 'hypotensive_drop' ? 'P001' : 'P003'
      ),
    [scenarioType]
  );

  const processedAll = useMemo(
    () => processBpStream(readings, modelType),
    [readings, modelType]
  );

  const visiblePoints = useMemo(
    () => processedAll.slice(0, currentMinute),
    [processedAll, currentMinute]
  );

  const latestPoint = visiblePoints[visiblePoints.length - 1] ?? processedAll[0];

  const firstRisk = useMemo(
    () => visiblePoints.find((p) => p.status === 'RISK_NEXT_5_MIN') ?? null,
    [visiblePoints]
  );
  const firstHypo = useMemo(
    () => visiblePoints.find((p) => p.status === 'HYPOTENSION_NOW') ?? null,
    [visiblePoints]
  );

  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.max(120, Math.round(1000 / speedMultiplier));
    const timer = window.setInterval(() => {
      setCurrentMinute((prev) => {
        if (prev >= readings.length) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speedMultiplier, readings.length]);

  useEffect(() => {
    if (!latestPoint) return;
    const meta = formatBpStatus(latestPoint.status);
    const pidRaw = scenarioType === 'hypotensive_drop' ? 'P001' : 'P003';
    const pidPseudo =
      scenarioType === 'hypotensive_drop' ? 'PID-9C4A1B82' : 'PID-4E12F709';

    const ev: MqttPipelineEvent = {
      id: `bp-${scenarioType}-${latestPoint.minute}-${modelType}`,
      timestamp: `Min ${String(latestPoint.minute).padStart(2, '0')}`,
      topic: `iot/edge/bp/${pidRaw}`,
      rawPatientId: pidRaw,
      pseudonymId: pidPseudo,
      deviceType: 'bp',
      summaryPayload: `SBP=${latestPoint.sbp} DBP=${latestPoint.dbp} MAP=${latestPoint.map}`,
      edgeStatus: latestPoint.status,
      severity: meta.severity,
      encryptedHexPreview: ((latestPoint.minute * 1315423911) >>> 0)
        .toString(16)
        .padStart(8, '0'),
      paillierCipherPreview: ((latestPoint.minute * 613 + Math.round(latestPoint.map)) >>> 0)
        .toString(16)
        .padStart(6, '0'),
      latencyMs:
        modelType === 'logistic'
          ? trainedModels.logisticMetrics.inferenceMs
          : trainedModels.randomForestMetrics.inferenceMs,
    };

    setPipelineEvents((prev) => {
      if (prev[0]?.id === ev.id) return prev;
      return [ev, ...prev].slice(0, 12);
    });

    onRecordEvent({
      topic: ev.topic,
      rawPatientId: ev.rawPatientId,
      pseudonymId: ev.pseudonymId,
      deviceType: ev.deviceType,
      summaryPayload: ev.summaryPayload,
      edgeStatus: ev.edgeStatus,
      severity: ev.severity,
      encryptedHexPreview: ev.encryptedHexPreview,
      paillierCipherPreview: ev.paillierCipherPreview,
      latencyMs: ev.latencyMs,
    });
  }, [latestPoint, scenarioType, modelType, trainedModels, onRecordEvent]);

  useEffect(() => {
    const maps = visiblePoints.map((p) => p.map);
    const lowestMap = maps.length > 0 ? Math.min(...maps) : null;
    onUpdateEvidence({
      bpFirstRiskStep: firstRisk?.minute ?? null,
      bpFirstHypotensionStep: firstHypo?.minute ?? null,
      bpLowestMap: lowestMap,
      bpModelComparison: {
        logistic: trainedModels.logisticMetrics,
        randomForest: trainedModels.randomForestMetrics,
      },
    });
  }, [visiblePoints, firstRisk, firstHypo, trainedModels, onUpdateEvidence]);

  const statusMeta = formatBpStatus(latestPoint.status);

  return (
    <div className="flex flex-col lg:flex-row gap-6 items-start">
      {/* Left Control Column */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div>
          <p className="text-xs font-mono text-blue-700 font-medium">
            Case Study II · Blood Pressure Monitor
          </p>
          <h2 className="text-lg font-semibold text-slate-900 mt-1">
            Hypotension Prediction Edge Model
          </h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Computes Mean Arterial Pressure (MAP) every simulated minute and extracts 6 rolling features over the last 10 readings to forecast hypotension 5 minutes ahead.
          </p>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause Stream' : 'Start Simulation'}
            </button>
            <button
              type="button"
              onClick={() =>
                setCurrentMinute((m) => Math.min(readings.length, m + 1))
              }
              aria-label="Step forward one minute"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setCurrentMinute(10);
              }}
              aria-label="Reset blood pressure simulation"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setScenarioType('hypotensive_drop');
              setCurrentMinute(34);
            }}
            className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Jump to Hypotension Onset (Min 34)
          </button>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-4">
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Simulated Patient Cohort
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setScenarioType('hypotensive_drop')}
                className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  scenarioType === 'hypotensive_drop'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                P001 (Dropping)
              </button>
              <button
                type="button"
                onClick={() => setScenarioType('stable_recovery')}
                className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  scenarioType === 'stable_recovery'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                P003 (Stable)
              </button>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Active Edge Classifier (train.py)
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setModelType('logistic')}
                className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  modelType === 'logistic'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Logistic Reg.
              </button>
              <button
                type="button"
                onClick={() => setModelType('random_forest')}
                className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  modelType === 'random_forest'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Random Forest
              </button>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Replay Speed (1 msg = 1 min)
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
              {[1, 3, 6].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setSpeedMultiplier(spd)}
                  className={`py-1.5 text-xs font-mono font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    speedMultiplier === spd
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1.5">
          <p className="font-medium text-slate-700">MAP & Alert Formula</p>
          <p className="font-mono">MAP = (SBP + 2 &times; DBP) &divide; 3</p>
          <p className="font-mono">HYPOTENSION_NOW: MAP &lt; {MAP_HYPOTENSION_THRESHOLD} mmHg</p>
          <p className="font-mono">RISK_NEXT_5_MIN: P(drop) &ge; 0.50</p>
          <p className="pt-1">
            Evaluation metrics apply to synthetic training/test patient cohorts, not real patients.
          </p>
        </div>
      </aside>

      {/* Main Telemetry Viewport */}
      <div className="flex-1 min-w-0 space-y-5">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">Mean Arterial Pressure</p>
            <div className="mt-1 flex items-baseline">
              <span
                data-testid="bp-map-value"
                className="text-2xl font-mono font-bold text-slate-900"
              >
                {latestPoint.map.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">mmHg</span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              SBP {latestPoint.sbp} / DBP {latestPoint.dbp}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">5-Min Risk Probability</p>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold text-slate-900">
                {latestPoint.activeProb !== null
                  ? (latestPoint.activeProb * 100).toFixed(1)
                  : '--'}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">%</span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              {modelType === 'logistic' ? 'Logistic Regression' : 'Random Forest'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">Prediction Status</p>
            <div className={`mt-1 text-lg font-mono font-bold ${statusMeta.colorClass}`}>
              <span data-testid="bp-status">
                {statusMeta.glyph} {latestPoint.status}
              </span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              Minute {latestPoint.minute} / {readings.length}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">Lead Time Before Drop</p>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold text-slate-900">
                {firstRisk && firstHypo
                  ? `${firstHypo.minute - firstRisk.minute} min`
                  : firstRisk
                  ? `Min ${firstRisk.minute}`
                  : 'None'}
              </span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              {firstRisk ? `Warned at Min ${firstRisk.minute}` : 'No risk alert yet'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <TimeSeriesChart
            testId="bp-map-chart"
            title="SBP, DBP & Mean Arterial Pressure (MAP)"
            unit="mmHg"
            xLabels={visiblePoints.map((p) => p.minute)}
            xAxisTitle="Simulated Time (min)"
            yMin={40}
            yMax={135}
            thresholds={[
              {value: 65, label: 'Hypotension < 65 mmHg', color: '#DC2626'},
            ]}
            series={[
              {
                id: 'sbp',
                label: 'SBP',
                color: '#94A3B8',
                dashed: true,
                values: visiblePoints.map((p) => p.sbp),
              },
              {
                id: 'map',
                label: 'MAP',
                color: '#2563EB',
                values: visiblePoints.map((p) => p.map),
              },
              {
                id: 'dbp',
                label: 'DBP',
                color: '#0EA5E9',
                values: visiblePoints.map((p) => p.dbp),
              },
            ]}
          />

          <TimeSeriesChart
            testId="bp-prob-chart"
            title="5-Minute Hypotension Risk Probability"
            unit="%"
            xLabels={visiblePoints.map((p) => p.minute)}
            xAxisTitle="Simulated Time (min)"
            yMin={0}
            yMax={100}
            thresholds={[{value: 50, label: 'Alert Threshold (50%)', color: '#D97706'}]}
            series={[
              {
                id: 'lr-prob',
                label: 'Logistic Regression',
                color: '#2563EB',
                values: visiblePoints.map((p) =>
                  p.logisticProb !== null ? Number((p.logisticProb * 100).toFixed(1)) : null
                ),
              },
              {
                id: 'rf-prob',
                label: 'Random Forest',
                color: '#059669',
                dashed: true,
                values: visiblePoints.map((p) =>
                  p.rfProb !== null ? Number((p.rfProb * 100).toFixed(1)) : null
                ),
              },
            ]}
          />
        </div>

        {/* 10-Reading Feature Vector Inspector */}
        <section className="bg-white border border-slate-200 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Last-10-Reading Edge Feature Vector (Minute {latestPoint.minute})
          </h3>
          {latestPoint.features ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono text-xs">
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">latest</span>
                <span className="text-sm font-semibold text-slate-900">
                  {latestPoint.features.latest} mmHg
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">mean</span>
                <span className="text-sm font-semibold text-slate-900">
                  {latestPoint.features.mean} mmHg
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">minimum</span>
                <span className="text-sm font-semibold text-slate-900">
                  {latestPoint.features.minimum} mmHg
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">spread</span>
                <span className="text-sm font-semibold text-slate-900">
                  {latestPoint.features.spread} mmHg
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">slope</span>
                <span className="text-sm font-semibold text-slate-900">
                  {latestPoint.features.slope} /min
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">recent_change</span>
                <span className="text-sm font-semibold text-slate-900">
                  {latestPoint.features.recentChange} mmHg
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Collecting 10 readings before feature extraction completes ({latestPoint.minute}/10).
            </p>
          )}
        </section>

        {/* Student Task: Logistic Regression vs Random Forest Comparison */}
        <section className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Student Task: Logistic Regression vs Random Forest Evaluation (train.py)
            </h3>
            <span className="text-xs text-slate-500">
              Held-out synthetic cohort evaluation metrics
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2 pr-4">Model</th>
                  <th className="py-2 pr-4">Precision</th>
                  <th className="py-2 pr-4">Recall</th>
                  <th className="py-2 pr-4">PR-AUC</th>
                  <th className="py-2 pr-4">Accuracy</th>
                  <th className="py-2">Edge Inference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {[trainedModels.logisticMetrics, trainedModels.randomForestMetrics].map(
                  (m) => {
                    const isSelected =
                      (modelType === 'logistic' && m.modelName.includes('Logistic')) ||
                      (modelType === 'random_forest' && m.modelName.includes('Random'));
                    return (
                      <tr
                        key={m.modelName}
                        onClick={() =>
                          setModelType(
                            m.modelName.includes('Logistic') ? 'logistic' : 'random_forest'
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2 pr-4 font-semibold text-slate-900">
                          {m.modelName} {isSelected ? '(Active)' : ''}
                        </td>
                        <td className="py-2 pr-4 text-slate-800">{m.precision.toFixed(3)}</td>
                        <td className="py-2 pr-4 text-slate-800">{m.recall.toFixed(3)}</td>
                        <td className="py-2 pr-4 font-semibold text-blue-700">
                          {m.prAuc.toFixed(3)}
                        </td>
                        <td className="py-2 pr-4 text-slate-800">{m.accuracy.toFixed(3)}</td>
                        <td className="py-2 text-slate-600">{m.inferenceMs} ms/sample</td>
                      </tr>
                    );
                  }
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-600 mt-3 leading-relaxed">
            Comparison: Logistic Regression provides smooth, well-calibrated probability ramps with ultra-low latency along linear downward MAP slopes, while Random Forest captures non-linear interactions between low minimum MAP, high spread, and negative slope.
          </p>
        </section>

        <MqttPipelineTray events={pipelineEvents} />
      </div>
    </div>
  );
};
