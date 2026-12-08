import React, {useState} from 'react';

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  dashed?: boolean;
  values: (number | null)[];
}

export interface ThresholdLine {
  value: number;
  label: string;
  color: string;
}

interface TimeSeriesChartProps {
  title: string;
  unit: string;
  xLabels: (string | number)[];
  xAxisTitle: string;
  series: ChartSeries[];
  thresholds?: ThresholdLine[];
  yMin: number;
  yMax: number;
  height?: number;
  testId?: string;
}

export const TimeSeriesChart: React.FC<TimeSeriesChartProps> = ({
  title,
  unit,
  xLabels,
  xAxisTitle,
  series,
  thresholds = [],
  yMin,
  yMax,
  height = 240,
  testId,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const padLeft = 52;
  const padRight = 24;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const count = Math.max(2, xLabels.length);
  const toX = (idx: number) =>
    padLeft + (idx / Math.max(1, count - 1)) * plotW;
  const toY = (val: number) => {
    const clamped = Math.min(yMax, Math.max(yMin, val));
    return padTop + ((yMax - clamped) / Math.max(0.0001, yMax - yMin)) * plotH;
  };

  const yTicks = 5;
  const tickValues = Array.from({length: yTicks}, (_, i) =>
    Number((yMin + ((yMax - yMin) * i) / (yTicks - 1)).toFixed(1))
  );

  const xTickStep = Math.max(1, Math.floor(xLabels.length / 7));

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    if (relX < padLeft || relX > width - padRight) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.round(((relX - padLeft) / plotW) * (xLabels.length - 1));
    if (idx >= 0 && idx < xLabels.length) {
      setHoverIdx(idx);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
        <div className="flex items-baseline gap-2">
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <span className="text-xs font-mono text-slate-500">({unit})</span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          {series.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block w-3.5 h-0.5"
                style={{
                  backgroundColor: s.color,
                  borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
                }}
              />
              <span>{s.label}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="relative">
        <svg
          data-testid={testId}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto cursor-crosshair select-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label={title}
        >
          {/* Horizontal grid lines */}
          {tickValues.map((tv) => {
            const y = toY(tv);
            return (
              <g key={tv}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {tv}
                </text>
              </g>
            );
          })}

          {/* Threshold reference lines */}
          {thresholds.map((t) => {
            if (t.value < yMin || t.value > yMax) return null;
            const y = toY(t.value);
            return (
              <g key={t.label}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke={t.color}
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                />
                <text
                  x={width - padRight - 6}
                  y={y - 5}
                  textAnchor="end"
                  fill={t.color}
                  stroke="#FFFFFF"
                  strokeWidth="3.5"
                  style={{paintOrder: 'stroke'}}
                  className="font-mono text-[10px] font-semibold"
                >
                  {t.label}
                </text>
              </g>
            );
          })}

          {/* Series paths */}
          {series.map((s) => {
            let d = '';
            let started = false;
            s.values.forEach((v, idx) => {
              if (v === null || Number.isNaN(v)) {
                started = false;
                return;
              }
              const x = toX(idx);
              const y = toY(v);
              d += started ? ` L ${x.toFixed(1)} ${y.toFixed(1)}` : `M ${x.toFixed(1)} ${y.toFixed(1)}`;
              started = true;
            });

            return (
              <path
                key={s.id}
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth="2"
                strokeDasharray={s.dashed ? '5 4' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            );
          })}

          {/* X-axis labels */}
          {xLabels.map((lbl, idx) => {
            if (idx % xTickStep !== 0 && idx !== xLabels.length - 1) return null;
            const x = toX(idx);
            return (
              <text
                key={`${lbl}-${idx}`}
                x={x}
                y={height - 12}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[10px]"
              >
                {lbl}
              </text>
            );
          })}

          <text
            x={padLeft + plotW / 2}
            y={height - 1}
            textAnchor="middle"
            className="fill-slate-400 text-[10px]"
          >
            {xAxisTitle}
          </text>

          {/* Interactive crosshair */}
          {hoverIdx !== null && hoverIdx < xLabels.length && (
            <g>
              <line
                x1={toX(hoverIdx)}
                y1={padTop}
                x2={toX(hoverIdx)}
                y2={padTop + plotH}
                stroke="#64748B"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              {series.map((s) => {
                const v = s.values[hoverIdx];
                if (v === null || v === undefined) return null;
                return (
                  <circle
                    key={s.id}
                    cx={toX(hoverIdx)}
                    cy={toY(v)}
                    r="3.5"
                    fill={s.color}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                );
              })}
            </g>
          )}
        </svg>

        {hoverIdx !== null && hoverIdx < xLabels.length && (
          <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs font-mono text-slate-700">
            <span className="font-semibold text-slate-900">
              {xAxisTitle}: {xLabels[hoverIdx]}
            </span>
            {series.map((s) => {
              const v = s.values[hoverIdx];
              return (
                <span key={s.id} style={{color: s.color}}>
                  {s.label}: {v !== null && v !== undefined ? `${v} ${unit}` : 'N/A'}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
