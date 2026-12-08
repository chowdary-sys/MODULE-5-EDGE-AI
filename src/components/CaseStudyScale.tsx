import React, {useEffect, useMemo, useState} from 'react';
import {Pause, Play, RotateCcw, SkipForward} from 'lucide-react';
import {
  computeHumiditySweepAt32C,
  generateScaleScenario,
  HeatRiskLevel,
  processScaleReading,
} from '../edge/heatIndex';
import {CaseStudyEvidence, MqttPipelineEvent} from '../edge/types';
import {TimeSeriesChart} from './SvgCharts';
import {MqttPipelineTray} from './MqttPipelineTray';

interface CaseStudyScaleProps {
  onRecordEvent: (ev: Omit<MqttPipelineEvent, 'id' | 'timestamp'>) => void;
  onUpdateEvidence: (patch: Partial<CaseStudyEvidence>) => void;
}

function formatHeatStatus(level: HeatRiskLevel): {
  glyph: string;
  colorClass: string;
  severity: 'normal' | 'warning' | 'critical';
} {
  switch (level) {
    case 'EXTREME_DANGER':
      return {glyph: '✖', colorClass: 'text-red-700', severity: 'critical'};
    case 'DANGER':
      return {glyph: '✖', colorClass: 'text-red-600', severity: 'critical'};
    case 'EXTREME_CAUTION':
      return {glyph: '▲', colorClass: 'text-amber-700', severity: 'warning'};
    case 'CAUTION':
      return {glyph: '▲', colorClass: 'text-amber-600', severity: 'warning'};
    default:
      return {glyph: '●', colorClass: 'text-emerald-700', severity: 'normal'};
  }
}

export const CaseStudyScale: React.FC<CaseStudyScaleProps> = ({
  onRecordEvent,
  onUpdateEvidence,
}) => {
  const [p2BodyWater, setP2BodyWater] = useState<number>(48.2);
  const [p2Bmi, setP2Bmi] = useState<number>(31.4);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(3);
  const [currentStep, setCurrentStep] = useState<number>(20);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [pipelineEvents, setPipelineEvents] = useState<MqttPipelineEvent[]>([]);

  const p1Scenario = useMemo(() => generateScaleScenario('P001', 40), []);
  const p2Scenario = useMemo(
    () =>
      generateScaleScenario('P002', 40, {
        bodyWaterPct: p2BodyWater,
        bmi: p2Bmi,
      }),
    [p2BodyWater, p2Bmi]
  );

  const p1Processed = useMemo(
    () => p1Scenario.map(processScaleReading),
    [p1Scenario]
  );
  const p2Processed = useMemo(
    () => p2Scenario.map(processScaleReading),
    [p2Scenario]
  );

  const visibleP1 = useMemo(
    () => p1Processed.slice(0, currentStep),
    [p1Processed, currentStep]
  );
  const visibleP2 = useMemo(
    () => p2Processed.slice(0, currentStep),
    [p2Processed, currentStep]
  );

  const latestP1 = visibleP1[visibleP1.length - 1] ?? p1Processed[0];
  const latestP2 = visibleP2[visibleP2.length - 1] ?? p2Processed[0];

  const humiditySweep32C = useMemo(() => computeHumiditySweepAt32C(), []);

  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.max(120, Math.round(1000 / speedMultiplier));
    const timer = window.setInterval(() => {
      setCurrentStep((prev) => {
        if (prev >= p1Scenario.length) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speedMultiplier, p1Scenario.length]);

  useEffect(() => {
    if (!latestP2) return;
    const meta = formatHeatStatus(latestP2.finalStatus);
    const ev: MqttPipelineEvent = {
      id: `scale-${latestP2.step}-${p2BodyWater}-${p2Bmi}`,
      timestamp: `Step ${String(latestP2.step).padStart(2, '0')}`,
      topic: 'iot/edge/scale/P002',
      rawPatientId: 'P002',
      pseudonymId: 'PID-7A2D8E14',
      deviceType: 'scale',
      summaryPayload: `HI=${latestP2.heatIndexF}°F Loss=${latestP2.weightLossPct}% H2O=${latestP2.bodyWaterPct}%`,
      edgeStatus: latestP2.finalStatus,
      severity: meta.severity,
      encryptedHexPreview: ((latestP2.step * 2166136261) >>> 0)
        .toString(16)
        .padStart(8, '0'),
      paillierCipherPreview: ((latestP2.step * 439 + Math.round(latestP2.heatIndexF)) >>> 0)
        .toString(16)
        .padStart(6, '0'),
      latencyMs: 0.8,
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
  }, [latestP2, p2BodyWater, p2Bmi, onRecordEvent]);

  useEffect(() => {
    const maxHi = visibleP2.reduce((m, p) => Math.max(m, p.heatIndexF), 0);
    onUpdateEvidence({
      scaleP001PeakStatus: latestP1?.finalStatus ?? 'CAUTION',
      scaleP002PeakStatus: latestP2?.finalStatus ?? 'EXTREME_CAUTION',
      scaleMaxHeatIndexF: maxHi > 0 ? Number(maxHi.toFixed(1)) : null,
    });
  }, [visibleP2, latestP1, latestP2, onUpdateEvidence]);

  const p1Meta = formatHeatStatus(latestP1.finalStatus);
  const p2Meta = formatHeatStatus(latestP2.finalStatus);

  return (
    <div className="flex flex-col lg:flex-row gap-6 items-start">
      {/* Left Control Column */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div>
          <p className="text-xs font-mono text-blue-700 font-medium">
            Case Study III · Body Composition Scale
          </p>
          <h2 className="text-lg font-semibold text-slate-900 mt-1">
            Heat Index & Personal Risk Edge Logic
          </h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Combines room temperature and humidity via the US NWS Heat Index, then escalates one risk level for fluid loss &ge; 2%, body water &lt; 50%, or BMI &ge; 30.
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
                setCurrentStep((s) => Math.min(p1Scenario.length, s + 1))
              }
              aria-label="Step forward one reading"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setCurrentStep(5);
              }}
              aria-label="Reset scale simulation"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentStep(38);
            }}
            className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Jump to Peak Heat Phase (Step 38)
          </button>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-4">
          <p className="text-xs font-semibold text-slate-900">
            Compare Person P002 Parameters (simulate.py)
          </p>
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="p2-water" className="font-medium text-slate-700">
                P002 Starting Body Water
              </label>
              <span className="font-mono font-semibold text-slate-900">
                {p2BodyWater.toFixed(1)}%
              </span>
            </div>
            <input
              id="p2-water"
              type="range"
              min={42}
              max={60}
              step={0.2}
              value={p2BodyWater}
              onChange={(e) => setP2BodyWater(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="p2-bmi" className="font-medium text-slate-700">
                P002 Body Mass Index (BMI)
              </label>
              <span className="font-mono font-semibold text-slate-900">
                {p2Bmi.toFixed(1)}
              </span>
            </div>
            <input
              id="p2-bmi"
              type="range"
              min={20}
              max={38}
              step={0.2}
              value={p2Bmi}
              onChange={(e) => setP2Bmi(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Replay Speed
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
          <p className="font-medium text-slate-700">NWS Categories & Escalation</p>
          <p className="font-mono">CAUTION: 80–89 °F · EXTREME_CAUTION: 90–102 °F</p>
          <p className="font-mono">DANGER: 103–124 °F · EXTREME_DANGER: &ge; 125 °F</p>
          <p className="pt-1">
            Personal risk cut-offs (loss &ge; 2%, water &lt; 50%, BMI &ge; 30) are teaching assumptions, not clinical limits.
          </p>
        </div>
      </aside>

      {/* Main Telemetry Viewport */}
      <div className="flex-1 min-w-0 space-y-5">
        {/* Environment KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">Room Temperature</p>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold text-slate-900">
                {latestP1.tempC.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">°C</span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              {latestP1.tempF.toFixed(1)} °F
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">Relative Humidity</p>
            <div className="mt-1 flex items-baseline">
              <span className="text-2xl font-mono font-bold text-slate-900">
                {latestP1.humidityPct.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">%</span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              Step {latestP1.step} / {p1Scenario.length}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">NWS Heat Index</p>
            <div className="mt-1 flex items-baseline">
              <span
                data-testid="scale-heat-index"
                className="text-2xl font-mono font-bold text-slate-900"
              >
                {latestP1.heatIndexF.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">°F</span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              Base: {latestP1.baseCategory} ({latestP1.heatIndexC} °C)
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500 font-medium">P002 Escalated Status</p>
            <div className={`mt-1 text-lg font-mono font-bold ${p2Meta.colorClass}`}>
              <span data-testid="scale-p2-status">
                {p2Meta.glyph} {latestP2.finalStatus}
              </span>
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1">
              P001: {latestP1.finalStatus}
            </p>
          </div>
        </div>

        {/* Side-by-Side Comparison: P001 vs P002 */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {label: 'Patient P001 (Baseline Healthy Hydration)', data: latestP1, meta: p1Meta},
            {label: 'Patient P002 (Elevated Risk Profile)', data: latestP2, meta: p2Meta},
          ].map((card) => (
            <div
              key={card.data.patientId}
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{card.label}</h3>
                <span className={`text-xs font-mono font-bold ${card.meta.colorClass}`}>
                  {card.meta.glyph} {card.data.finalStatus}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-xs">
                <div>
                  <span className="text-slate-500 block">Weight Loss</span>
                  <span className="font-semibold text-slate-900">
                    {card.data.weightLossPct.toFixed(2)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Body Water</span>
                  <span className="font-semibold text-slate-900">
                    {card.data.bodyWaterPct.toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">BMI</span>
                  <span className="font-semibold text-slate-900">
                    {card.data.bmi.toFixed(1)}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-600 pt-1 border-t border-slate-100">
                {card.data.personalRiskTriggers.length > 0
                  ? `Escalated (+1 level from ${card.data.baseCategory}): ${card.data.personalRiskTriggers.join(' · ')}`
                  : `No personal risk triggers active (remains at base ${card.data.baseCategory})`}
              </p>
            </div>
          ))}
        </section>

        {/* Charts: Live Heat Index Trajectory + Student Task 32C Humidity Curve */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <TimeSeriesChart
            testId="scale-heat-chart"
            title="Warming Room Heat Index vs Ambient Temperature"
            unit="°F"
            xLabels={visibleP1.map((p) => p.step)}
            xAxisTitle="Simulation Step"
            yMin={70}
            yMax={155}
            thresholds={[
              {value: 80, label: 'Caution (80°F)', color: '#CA8A04'},
              {value: 90, label: 'Extreme Caution (90°F)', color: '#D97706'},
              {value: 103, label: 'Danger (103°F)', color: '#EA580C'},
              {value: 125, label: 'Extreme Danger (125°F)', color: '#DC2626'},
            ]}
            series={[
              {
                id: 'temp-f',
                label: 'Room Air Temp',
                color: '#94A3B8',
                dashed: true,
                values: visibleP1.map((p) => p.tempF),
              },
              {
                id: 'heat-index-f',
                label: 'NWS Heat Index',
                color: '#DC2626',
                values: visibleP1.map((p) => p.heatIndexF),
              },
            ]}
          />

          <TimeSeriesChart
            testId="scale-humidity-32c-chart"
            title="Student Task: Heat Index vs Relative Humidity at 32 °C (89.6 °F)"
            unit="°F"
            xLabels={humiditySweep32C.map((p) => `${p.humidityPct}%`)}
            xAxisTitle="Relative Humidity (%)"
            yMin={80}
            yMax={150}
            thresholds={[
              {value: 90, label: 'Extreme Caution (90°F)', color: '#D97706'},
              {value: 103, label: 'Danger (103°F)', color: '#EA580C'},
              {value: 125, label: 'Extreme Danger (125°F)', color: '#DC2626'},
            ]}
            series={[
              {
                id: 'hi-32c',
                label: 'Heat Index at 32 °C',
                color: '#2563EB',
                values: humiditySweep32C.map((p) => p.heatIndexF),
              },
            ]}
          />
        </div>

        <section className="bg-white border border-slate-200 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-slate-900 mb-1.5">
            Student Task Analysis: Why Heat Index Accelerates Non-Linearly at 32 °C
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            At a constant 32 °C (89.6 °F), Heat Index increases slowly at low humidity (87.8 °F at 20% RH) because dry air permits rapid evaporative sweat cooling. Above ~50% relative humidity, higher ambient vapor pressure sharply impedes sweat evaporation from the skin, causing apparent temperature to surge non-linearly past 103 °F (Danger at ~65% RH) and above 125 °F (Extreme Danger at ~85% RH).
          </p>
        </section>

        <MqttPipelineTray events={pipelineEvents} />
      </div>
    </div>
  );
};
