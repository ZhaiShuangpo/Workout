import { useId, useState } from 'react';

export interface ChartDatum {
  label: string;
  value: number;
}

function formatAxisNumber(val: number): string {
  if (Math.abs(val) >= 1000) {
    const k = val / 1000;
    return `${Number(k.toFixed(k >= 10 ? 0 : 1))}k`;
  }
  return `${Math.round(val * 10) / 10}`;
}

export function SvgLineChart({
  data,
  height = 190,
  color = 'var(--primary-color)',
  unit = 'kg',
  seriesName = '数值'
}: {
  data: ChartDatum[];
  height?: number;
  color?: string;
  unit?: string;
  seriesName?: string;
}) {
  const gradId = useId();
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (data.length === 0) return null;

  const width = 360;
  const padLeft = 38;
  const padRight = 14;
  const padTop = 26;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = data.map(d => d.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin;
  const padY = span === 0 ? Math.max(1, rawMin * 0.06) : span * 0.16;
  const yMin = Math.max(0, rawMin - padY);
  const yMax = rawMax + padY;
  const yRange = Math.max(0.001, yMax - yMin);

  const getX = (i: number) =>
    data.length === 1 ? padLeft + plotW / 2 : padLeft + (i / (data.length - 1)) * plotW;
  const getY = (val: number) => padTop + plotH - ((val - yMin) / yRange) * plotH;

  const points = data.map((d, i) => ({ x: getX(i), y: getY(d.value), ...d }));
  const polylinePoints = points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    points.length > 1
      ? `M ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
        points.map(p => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
        ` L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [0, 0.33, 0.67, 1].map(t => yMin + t * yRange);
  const maxXLabels = 6;
  const xStep = Math.max(1, Math.ceil(data.length / maxXLabels));

  const highlightedIdx = activeIdx !== null && activeIdx < data.length ? activeIdx : data.length - 1;
  const activePoint = points[highlightedIdx];

  return (
    <div style={{ position: 'relative', width: '100%', userSelect: 'none' }}>
      {activePoint && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            marginBottom: '2px',
            fontSize: '11px'
          }}
        >
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '10px',
              backgroundColor: 'var(--bg-color)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-color)'
            }}
          >
            {activePoint.label} · {seriesName}:{' '}
            <strong style={{ color }}>{activePoint.value.toLocaleString()} {unit}</strong>
          </span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: `${height}px`, display: 'block' }}
        onMouseLeave={() => setActiveIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.22} />
            <stop offset="100%" stopColor={color} stopOpacity={0.0} />
          </linearGradient>
        </defs>

        {yTicks.map((tick, idx) => {
          const y = getY(tick);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--border-color)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={y + 3.5}
                textAnchor="end"
                fill="var(--text-color)"
                opacity={0.6}
                fontSize="10"
              >
                {formatAxisNumber(tick)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

        {points.length > 1 && (
          <polyline
            fill="none"
            stroke={color}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}

        {points.map((p, idx) => {
          const showLabel = idx % xStep === 0 || idx === points.length - 1;
          const isHighlighted = idx === highlightedIdx;
          const sliceW = data.length === 1 ? plotW : plotW / data.length;
          return (
            <g key={idx}>
              {showLabel && (
                <text
                  x={p.x}
                  y={height - 6}
                  textAnchor="middle"
                  fill="var(--text-color)"
                  opacity={0.65}
                  fontSize="10"
                >
                  {p.label}
                </text>
              )}
              {isHighlighted && (
                <line
                  x1={p.x}
                  x2={p.x}
                  y1={padTop}
                  y2={padTop + plotH}
                  stroke={color}
                  strokeOpacity={0.35}
                  strokeDasharray="2 2"
                />
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r={isHighlighted ? 4.5 : 3}
                fill={isHighlighted ? color : 'var(--surface-color)'}
                stroke={color}
                strokeWidth="2"
              />
              <rect
                x={p.x - sliceW / 2}
                y={padTop}
                width={sliceW}
                height={plotH}
                fill="transparent"
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => setActiveIdx(idx)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function SvgBarChart({
  data,
  height = 190,
  color = 'var(--primary-color)',
  unit = 'kg',
  seriesName = '容量'
}: {
  data: ChartDatum[];
  height?: number;
  color?: string;
  unit?: string;
  seriesName?: string;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (data.length === 0) return null;

  const width = 360;
  const padLeft = 38;
  const padRight = 12;
  const padTop = 22;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(10, Math.max(...data.map(d => d.value)) * 1.15);
  const yTicks = [0, 0.33, 0.67, 1].map(t => t * maxVal);
  const getY = (val: number) => padTop + plotH - (val / maxVal) * plotH;

  const slotW = plotW / data.length;
  const barW = Math.min(28, Math.max(10, slotW * 0.56));

  const highlightedIdx = activeIdx !== null && activeIdx < data.length ? activeIdx : data.length - 1;
  const activeItem = data[highlightedIdx];

  return (
    <div style={{ position: 'relative', width: '100%', userSelect: 'none' }}>
      {activeItem && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            marginBottom: '2px',
            fontSize: '11px'
          }}
        >
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '10px',
              backgroundColor: 'var(--bg-color)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-color)'
            }}
          >
            {activeItem.label} · {seriesName}:{' '}
            <strong style={{ color }}>{Math.round(activeItem.value).toLocaleString()} {unit}</strong>
          </span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: `${height}px`, display: 'block' }}
        onMouseLeave={() => setActiveIdx(null)}
      >
        {yTicks.map((tick, idx) => {
          const y = getY(tick);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--border-color)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={y + 3.5}
                textAnchor="end"
                fill="var(--text-color)"
                opacity={0.6}
                fontSize="10"
              >
                {formatAxisNumber(tick)}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padLeft + idx * slotW + slotW / 2;
          const barH = Math.max(2, (d.value / maxVal) * plotH);
          const y = padTop + plotH - barH;
          const isHighlighted = idx === highlightedIdx;
          return (
            <g key={idx}>
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={barH}
                rx={4}
                fill={color}
                opacity={isHighlighted ? 1 : 0.72}
              />
              <text
                x={cx}
                y={height - 6}
                textAnchor="middle"
                fill="var(--text-color)"
                opacity={isHighlighted ? 1 : 0.65}
                fontWeight={isHighlighted ? 'bold' : 'normal'}
                fontSize="10"
              >
                {d.label}
              </text>
              <rect
                x={padLeft + idx * slotW}
                y={padTop}
                width={slotW}
                height={plotH}
                fill="transparent"
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => setActiveIdx(idx)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
