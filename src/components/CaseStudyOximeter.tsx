import React, {useEffect, useMemo, useState} from 'react';
import {Pause, Play, RotateCcw, SkipForward} from 'lucide-react';
import {
  ArdsStatus,
  compareOximeterWindows,
  generateOximeterScenario,
  PERFUSION_INDEX_MIN,
  processOximeterStream,
} from '../edge/ards';
import {CaseStudyEvidence, MqttPipelineEvent} from '../edge/types';
import {TimeSeriesChart} from './SvgCharts';
import {MqttPipelineTray} from './MqttPipelineTray';

interface CaseStudyOximeterProps {
  onRecordEvent: (ev: Omit<MqttPipelineEvent, 'id' | 'timestamp'>) => void;
  onUpdateEvidence: (patch: Partial<CaseStudyEvidence>) => void;
}

function formatStatusDisplay(status: ArdsStatus): {
  glyph: string;
  colorClass: string;
  severity: 'normal' | 'warning' | 'critical';
} {
  switch (status) {
    case 'SEVERE_RANGE':
      return {glyph: '✖', colorClass: 'text-red-700', severity: 'critical'};
    case 'MODERATE_RANGE':
      return {glyph: '✖', colorClass: 'text-red-600', severity: 'critical'};
    case 'MILD_RANGE':
      return {glyph: '▲', colorClass: 'text-amber-700', severity: 'warning'};
    case 'POOR_SIGNAL':
      return {glyph: '▲', colorClass: 'text-amber-600', severity: 'warning'};
    case 'WARMING_UP':
      return {glyph: '○', colorClass: 'text-slate-600', severity: 'normal'};
    default:
      return {glyph: '●', colorClass: 'text-emerald-700', severity: 'normal'};
  }
}

export const CaseStudyOximeter: React.FC<CaseStudyOximeterProps> = ({
  onRecordEvent,
  onUpdateEvidence,
}) => {
  const [fio2Pct, setFio2Pct] = useState<number>(40);
  const [windowSize, setWindowSize] = useState<number>(30);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(4);
  const [currentStep, setCurrentStep] = useState<number>(38);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [pipelineEvents, setPipelineEvents] = useState<MqttPipelineEvent[]>([]);

  const scenario = useMemo(
    () => generateOximeterScenario(140, fio2Pct / 100, 'P001'),
    [fio2Pct]
  );

  const processedAll = useMemo(
    () => processOximeterStream(scenario, windowSize, PERFUSION_INDEX_MIN),
    [scenario, windowSize]
  );

  const windowComparison = useMemo(
    () => compareOximeterWindows(scenario, [5, 30, 60]),
    [scenario]
  );

  const visiblePoints = useMemo(
    () => processedAll.slice(0, currentStep),
    [processedAll, currentStep]
  );

  const latestPoint = visiblePoints[visiblePoints.length - 1] ?? processedAll[0];

  const firstAlertPoint = useMemo(
    () => visiblePoints.find((p) => p.alertTriggered) ?? null,
    [visiblePoints]
  );

  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.max(80, Math.round(1000 / speedMultiplier));
    const timer = window.setInterval(() => {
      setCurrentStep((prev) => {
        if (prev >= scenario.length) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speedMultiplier, scenario.length]);

  useEffect(() => {
    if (!latestPoint) return;
    const display = formatStatusDisplay(latestPoint.status);
    const hexPreview = ((latestPoint.step * 2654435761) >>> 0)
      .toString(16)
      .padStart(8, '0');
    const paillierPreview = ((latestPoint.step * 997 + Math.round(latestPoint.rawSpo2)) >>> 0)
      .toString(16)
      .padStart(6, '0');

    const ev: MqttPipelineEvent = {
      id: `ox-${latestPoint.step}-${windowSize}`,
      timestamp: `T+${String(latestPoint.timestampSec).padStart(3, '0')}s`,
      topic: 'iot/edge/oximeter/P001',
      rawPatientId: 'P001',
      pseudonymId: 'PID-9C4A1B82',
      deviceType: 'oximeter',
      summaryPayload: `SpO2=${latestPoint.rawSpo2}% FiO2=${(latestPoint.fio2 * 100).toFixed(0)}% PI=${latestPoint.perfusionIndex}`,
      edgeStatus: latestPoint.status,
      severity: display.severity,
      encryptedHexPreview: hexPreview,
      paillierCipherPreview: paillierPreview,
      latencyMs: 1.4,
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
  }, [latestPoint, windowSize, onRecordEvent]);

  useEffect(() => {
    const sfValues = visiblePoints
      .map((p) => p.sfRatio)
      .filter((v): v is number => v !== null);
    const lowestSf = sfValues.length > 0 ? Math.min(...sfValues) : null;
    const rank: Record<ArdsStatus, number> = {
      POOR_SIGNAL: 0,
      WARMING_UP: 0,
      NORMAL: 1,
      MILD_RANGE: 2,
      MODERATE_RANGE: 3,
      SEVERE_RANGE: 4,
    };
    let peak = latestPoint?.status ?? 'NORMAL';
    for (const p of visiblePoints) {
      if (rank[p.status] > rank[peak]) peak = p.status;
    }

    onUpdateEvidence({
      oximeterFirstAlertStep: firstAlertPoint?.step ?? null,
      oximeterFirstAlertTime: firstAlertPoint
        ? `T+${firstAlertPoint.timestampSec}s (S/F ${firstAlertPoint.sfRatio})`
        : null,
      oximeterLowestSf: lowestSf,
      oximeterPeakStatus: peak,
      oximeterSamplesProcessed: visiblePoints.length,
    });
  }, [visiblePoints, firstAlertPoint, latestPoint, onUpdateEvidence]);

  const statusMeta = formatStatusDisplay(latestPoint.status);

  return (
    <div className="flex flex-col lg:flex-row gap-6 items-start">
      {/* Left Control Column */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div>
          <p className="text-xs font-mono text-blue-700 font-medium">
            Case Study I · Pulse Oximeter
          </p>
          <h2 className="text-lg font-semibold text-slate-900 mt-1">
            ARDS Screening Edge Server
          </h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Simulates patient P001 on supplemental oxygen whose SpO2 gradually declines. Weak perfusion readings are filtered before computing the median S/F ratio.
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
                setCurrentStep((s) => Math.min(scenario.length, s + 1))
              }
              aria-label="Step forward one second"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setCurrentStep(10);
              }}
              aria-label="Reset oximeter simulation"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentStep(115);
            }}
            className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Jump to Moderate ARDS Phase (T+115s)
          </button>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-4">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="ox-fio2" className="font-medium text-slate-700">
                Oxygen Concentration (FiO2)
              </label>
              <span className="font-mono font-semibold text-slate-900">
                {fio2Pct}% ({(fio2Pct / 100).toFixed(2)})
              </span>
            </div>
            <input
              id="ox-fio2"
              type="range"
              min={21}
              max={80}
              step={1}
              value={fio2Pct}
              onChange={(e) => setFio2Pct(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Median Smoothing Window (analytics.py)
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
              {[5, 30, 60].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWindowSize(w)}
                  className={`py-1.5 text-xs font-mono font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    windowSize === w
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  N = {w}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Replay Speed
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
              {[1, 4, 10].map((spd) => (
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
          <p className="font-medium text-slate-700">Edge Threshold Rules</p>
          <p className="font-mono">POOR_SIGNAL: PI &lt; {PERFUSION_INDEX_MIN}</p>
          <p className="font-mono">MILD_RANGE: 235 &lt; S/F &le; 315</p>
          <p className="font-mono">MODERATE_RANGE: 148 &lt; S/F &le; 235</p>
          <p className="font-mono">SEVERE_RANGE: S/F &le; 148</p>
          <p className="pt-1 text-slate-500">
            Teaching simulation only. Screens oxygen levels; clinical ARDS diagnosis requires history and chest imaging.
          </p>
        </div>
      </aside>

      {/* Main Telemetry Viewport */}
      <div className="flex-1 min-w-0 space-y-5">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">Smoothed SpO2 (Median)</p>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold text-slate-900">
                {latestPoint.smoothedSpo2 !== null ? latestPoint.smoothedSpo2.toFixed(1) : '--'}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">%</span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              Raw: {latestPoint.rawSpo2}% · PI {latestPoint.perfusionIndex}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">S/F Ratio (SpO2 / FiO2)</p>
            <div className="mt-1 flex items-baseline">
              <span
                data-testid="oximeter-sf-ratio"
                className="text-2xl font-mono font-bold text-slate-900"
              >
                {latestPoint.sfRatio !== null ? latestPoint.sfRatio.toFixed(1) : '--'}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">ratio</span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              Buffer: {latestPoint.goodWindowCount}/{windowSize} good
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">Edge Screening Status</p>
            <div className={`mt-1 text-lg font-mono font-bold ${statusMeta.colorClass}`}>
              <span data-testid="oximeter-status">
                {statusMeta.glyph} {latestPoint.status}
              </span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              Step {latestPoint.step} / {scenario.length}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">First Alert Evidence</p>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold text-slate-900">
                {firstAlertPoint ? `T+${firstAlertPoint.timestampSec}s` : 'Pending'}
              </span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              {firstAlertPoint
                ? `S/F ${firstAlertPoint.sfRatio} (${firstAlertPoint.status})`
                : 'Awaiting S/F <= 315'}
            </p>
          </div>
        </div>

        {/* Dual Charts */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <TimeSeriesChart
            testId="oximeter-spo2-chart"
            title="Raw vs Median-Smoothed SpO2 Stream"
            unit="%"
            xLabels={visiblePoints.map((p) => p.step)}
            xAxisTitle="Elapsed Time (s)"
            yMin={55}
            yMax={102}
            thresholds={[{value: 97, label: 'S/F Check Gate (97%)', color: '#64748B'}]}
            series={[
              {
                id: 'raw-spo2',
                label: 'Raw SpO2',
                color: '#94A3B8',
                dashed: true,
                values: visiblePoints.map((p) => p.rawSpo2),
              },
              {
                id: 'smooth-spo2',
                label: `Median (N=${windowSize})`,
                color: '#2563EB',
                values: visiblePoints.map((p) => p.smoothedSpo2),
              },
            ]}
          />

          <TimeSeriesChart
            testId="oximeter-sf-chart"
            title="ARDS S/F Ratio Trajectory (SpO2 / FiO2)"
            unit="S/F"
            xLabels={visiblePoints.map((p) => p.step)}
            xAxisTitle="Elapsed Time (s)"
            yMin={120}
            yMax={350}
            thresholds={[
              {value: 315, label: 'Mild <= 315', color: '#D97706'},
              {value: 235, label: 'Moderate <= 235', color: '#EA580C'},
              {value: 148, label: 'Severe <= 148', color: '#DC2626'},
            ]}
            series={[
              {
                id: 'sf-ratio',
                label: 'S/F Ratio',
                color: '#0284C7',
                values: visiblePoints.map((p) => p.sfRatio),
              },
            ]}
          />
        </div>

        {/* Student Task Comparison Table */}
        <section className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Student Task: Smoothing Window Trade-off (N = 5 vs 30 vs 60)
            </h3>
            <span className="text-xs text-slate-500">
              Click any row to apply that window size to the live edge server
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2 pr-4">Window (analytics.py)</th>
                  <th className="py-2 pr-4">First Alert Step</th>
                  <th className="py-2 pr-4">False Baseline Alerts</th>
                  <th className="py-2 pr-4">Detection Delay After Onset</th>
                  <th className="py-2">Peak Classification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {windowComparison.map((row) => {
                  const isCurrent = row.windowSize === windowSize;
                  return (
                    <tr
                      key={row.windowSize}
                      onClick={() => setWindowSize(row.windowSize)}
                      className={`cursor-pointer transition-colors ${
                        isCurrent ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2 pr-4 font-semibold text-slate-900">
                        N = {row.windowSize} readings {isCurrent ? '(Active)' : ''}
                      </td>
                      <td className="py-2 pr-4 text-slate-700">
                        {row.firstAlertStep !== null ? `T+${row.firstAlertStep}s` : 'None'}
                      </td>
                      <td className="py-2 pr-4 text-slate-700">
                        {row.falseAlertsDuringBaseline}
                      </td>
                      <td className="py-2 pr-4 text-slate-700">
                        {row.detectionDelaySec !== null
                          ? `+${row.detectionDelaySec}s`
                          : 'Not reached'}
                      </td>
                      <td className="py-2 text-slate-900">{row.peakSeverity}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-600 mt-3 leading-relaxed">
            Observation: Smaller windows (N = 5) react immediately but trigger false alerts during transient SpO2 dips, whereas larger windows (N = 60) eliminate transient noise at the expense of a noticeable detection delay once true hypoxemia begins. N = 30 balances artifact rejection with timely screening.
          </p>
        </section>

        <MqttPipelineTray events={pipelineEvents} />
      </div>
    </div>
  );
};
