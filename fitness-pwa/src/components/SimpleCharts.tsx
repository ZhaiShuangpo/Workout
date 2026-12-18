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

/**
 * 构建平滑三次贝塞尔路径（单调防过冲，兼顾数据真实性与视觉流畅感）
 */
function buildSmoothLinePath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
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
  const padTop = 20;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = data.map(d => d.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin;
  const padY = span === 0 ? Math.max(1, rawMin * 0.06) : span * 0.18;
  const yMin = Math.max(0, rawMin - padY);
  const yMax = rawMax + padY;
  const yRange = Math.max(0.001, yMax - yMin);

  const getX = (i: number) =>
    data.length === 1 ? padLeft + plotW / 2 : padLeft + (i / (data.length - 1)) * plotW;
  const getY = (val: number) => padTop + plotH - ((val - yMin) / yRange) * plotH;

  const points = data.map((d, i) => ({ x: getX(i), y: getY(d.value), ...d }));
  const linePath = buildSmoothLinePath(points);
  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [0, 0.33, 0.67, 1].map(t => yMin + t * yRange);
  const maxXLabels = 6;
  const xStep = Math.max(1, Math.ceil(data.length / maxXLabels));

  const highlightedIdx = activeIdx !== null && activeIdx < data.length ? activeIdx : data.length - 1;
  const activePoint = points[highlightedIdx];

  return (
    <div style={{ position: 'relative', width: '100%', userSelect: 'none' }}>
      {activePoint && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '6px' }}>
          <span
            className="num"
            style={{
              fontSize: '0.75rem',
              padding: '3px 10px',
              borderRadius: '999px',
              backgroundColor: 'var(--surface-subtle)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px'
            }}
          >
            <span>{activePoint.label}</span>
            <span>·</span>
            <span>{seriesName}</span>
            <strong style={{ color }}>{activePoint.value.toLocaleString()} {unit}</strong>
          </span>
        </div>
      )}

      <svg
        role="img"
        aria-label={`${seriesName}趋势图`}
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: `${height}px`, display: 'block' }}
        onMouseLeave={() => setActiveIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.26} />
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
                strokeDasharray={idx === 0 ? undefined : '3 4'}
                strokeWidth="1"
              />
              <text
                x={padLeft - 7}
                y={y + 3.5}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="10"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatAxisNumber(tick)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke={color}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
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
                  y={height - 7}
                  textAnchor="middle"
                  fill={isHighlighted ? 'var(--text-color)' : 'var(--text-muted)'}
                  fontWeight={isHighlighted ? 700 : 500}
                  fontSize="10"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {p.label}
                </text>
              )}
              {isHighlighted && (
                <>
                  <line
                    x1={p.x}
                    x2={p.x}
                    y1={padTop}
                    y2={padTop + plotH}
                    stroke={color}
                    strokeOpacity={0.28}
                    strokeDasharray="2 3"
                  />
                  <circle cx={p.x} cy={p.y} r={9} fill={color} fillOpacity={0.16} />
                </>
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r={isHighlighted ? 4.5 : 2.8}
                fill={isHighlighted ? color : 'var(--surface-color)'}
                stroke={color}
                strokeWidth={isHighlighted ? '2.2' : '1.8'}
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
  const barGradId = useId();
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (data.length === 0) return null;

  const width = 360;
  const padLeft = 38;
  const padRight = 12;
  const padTop = 18;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(10, Math.max(...data.map(d => d.value)) * 1.15);
  const yTicks = [0, 0.33, 0.67, 1].map(t => t * maxVal);
  const getY = (val: number) => padTop + plotH - (val / maxVal) * plotH;

  const slotW = plotW / data.length;
  const barW = Math.min(28, Math.max(12, slotW * 0.54));

  const highlightedIdx = activeIdx !== null && activeIdx < data.length ? activeIdx : data.length - 1;
  const activeItem = data[highlightedIdx];

  return (
    <div style={{ position: 'relative', width: '100%', userSelect: 'none' }}>
      {activeItem && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '6px' }}>
          <span
            className="num"
            style={{
              fontSize: '0.75rem',
              padding: '3px 10px',
              borderRadius: '999px',
              backgroundColor: 'var(--surface-subtle)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px'
            }}
          >
            <span>{activeItem.label}</span>
            <span>·</span>
            <span>{seriesName}</span>
            <strong style={{ color }}>{Math.round(activeItem.value).toLocaleString()} {unit}</strong>
          </span>
        </div>
      )}

      <svg
        role="img"
        aria-label={`${seriesName}柱状图`}
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: `${height}px`, display: 'block' }}
        onMouseLeave={() => setActiveIdx(null)}
      >
        <defs>
          <linearGradient id={barGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={1} />
            <stop offset="100%" stopColor={color} stopOpacity={0.55} />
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
                strokeDasharray={idx === 0 ? undefined : '3 4'}
                strokeWidth="1"
              />
              <text
                x={padLeft - 7}
                y={y + 3.5}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="10"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatAxisNumber(tick)}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padLeft + idx * slotW + slotW / 2;
          const barH = Math.max(4, (d.value / maxVal) * plotH);
          const y = padTop + plotH - barH;
          const isHighlighted = idx === highlightedIdx;
          return (
            <g key={idx}>
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={barH}
                rx={6}
                fill={isHighlighted ? `url(#${barGradId})` : color}
                opacity={isHighlighted ? 1 : 0.34}
              />
              <text
                x={cx}
                y={height - 7}
                textAnchor="middle"
                fill={isHighlighted ? 'var(--text-color)' : 'var(--text-muted)'}
                fontWeight={isHighlighted ? 700 : 500}
                fontSize="10"
                style={{ fontVariantNumeric: 'tabular-nums' }}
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
