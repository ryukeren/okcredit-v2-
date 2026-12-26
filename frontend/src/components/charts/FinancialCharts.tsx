import { useId, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { formatCurrency } from '../../utils/format';

export const CHART_PALETTE = [
  '#60A5FA', // Sky Blue
  '#22C55E', // Emerald
  '#F59E0B', // Amber
  '#EC4899', // Pink
  '#8B5CF6', // Violet
  '#14B8A6', // Teal
  '#F97316', // Coral
];

function ChartEmptyState({ message }: { message: string }) {
  return (
    <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface-muted/40 px-4 text-center">
      <BarChart3 className="h-6 w-6 text-ink-muted mb-2" />
      <p className="text-xs text-ink-secondary">{message}</p>
    </div>
  );
}

export interface BarTrendDatum {
  label: string;
  value: number;
  subLabel?: string;
}

export function SalesBarTrendChart({
  data,
  emptyMessage = 'No sales data recorded in this period.',
  highlightColor = '#60A5FA',
}: {
  data: BarTrendDatum[];
  emptyMessage?: string;
  highlightColor?: string;
}) {
  const patternId = useId().replace(/:/g, '');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0 || data.every((d) => d.value <= 0)) {
    return <ChartEmptyState message={emptyMessage} />;
  }

  const maxVal = Math.max(...data.map((d) => d.value), 1);
  const peakIdx = data.reduce((best, cur, i) => (cur.value > data[best].value ? i : best), 0);
  const activeIdx = hoveredIdx ?? peakIdx;

  const width = Math.max(460, data.length * 46);
  const height = 210;
  const padLeft = 10;
  const padRight = 10;
  const padTop = 34;
  const padBottom = 32;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const step = chartW / data.length;
  const barW = Math.min(34, Math.max(14, step * 0.62));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[380px] h-56 select-none"
        role="img"
        aria-label="Sales trend chart"
      >
        <defs>
          <pattern
            id={`hatch-${patternId}`}
            width="6"
            height="6"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <rect width="6" height="6" fill="rgb(var(--color-surface-muted))" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke="rgb(var(--color-border-strong))"
              strokeWidth="2"
              strokeOpacity="0.6"
            />
          </pattern>
        </defs>

        {[0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padTop + chartH * (1 - frac);
          return (
            <line
              key={frac}
              x1={padLeft}
              x2={width - padRight}
              y1={y}
              y2={y}
              stroke="rgb(var(--color-border))"
              strokeDasharray="3 4"
              strokeOpacity="0.7"
            />
          );
        })}

        {data.map((item, idx) => {
          const barH = Math.max(6, (item.value / maxVal) * chartH);
          const x = padLeft + idx * step + (step - barW) / 2;
          const y = padTop + chartH - barH;
          const isActive = idx === activeIdx;

          return (
            <g
              key={`${item.label}-${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={Math.min(10, barW / 2)}
                fill={isActive ? highlightColor : `url(#hatch-${patternId})`}
                stroke={isActive ? highlightColor : 'rgb(var(--color-border-strong))'}
                strokeWidth={1}
              />

              {isActive && (
                <g
                  transform={`translate(${Math.max(
                    padLeft + 54,
                    Math.min(width - padRight - 54, x + barW / 2)
                  )}, ${Math.max(22, y - 6)})`}
                >
                  <rect
                    x={-52}
                    y={-18}
                    width={104}
                    height={20}
                    rx={10}
                    fill="rgb(var(--color-pill-active))"
                  />
                  <text
                    textAnchor="middle"
                    y={-5}
                    fill="rgb(var(--color-pill-active-fg))"
                    fontSize="10"
                    fontWeight="600"
                  >
                    {formatCurrency(item.value)}
                  </text>
                </g>
              )}

              <text
                x={x + barW / 2}
                y={height - 10}
                textAnchor="middle"
                fill="rgb(var(--color-ink-muted))"
                fontSize="10"
              >
                {item.label.length > 10 ? item.label.slice(-5) : item.label}
              </text>
            </g>
          );
        })}
      </svg>
      {data[activeIdx] && (
        <div className="mt-1 flex items-center justify-between text-xs text-ink-secondary px-1">
          <span>
            Selected: <strong className="text-ink">{data[activeIdx].label}</strong>
            {data[activeIdx].subLabel ? ` · ${data[activeIdx].subLabel}` : ''}
          </span>
          <span className="font-semibold text-ink">{formatCurrency(data[activeIdx].value)}</span>
        </div>
      )}
    </div>
  );
}

export function AreaTrendChart({
  data,
  strokeColor,
  emptyMessage,
}: {
  data: Array<{ label: string; value: number }>;
  strokeColor: string;
  emptyMessage: string;
}) {
  const gradId = useId().replace(/:/g, '');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0 || data.every((d) => d.value === 0)) {
    return <ChartEmptyState message={emptyMessage} />;
  }

  const width = 460;
  const height = 190;
  const padL = 16;
  const padR = 16;
  const padT = 24;
  const padB = 30;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const maxVal = Math.max(...data.map((d) => d.value), 1);

  const points = data.map((d, idx) => {
    const x =
      data.length === 1 ? padL + chartW / 2 : padL + (idx / (data.length - 1)) * chartW;
    const y = padT + chartH - (d.value / maxVal) * chartH;
    return { x, y, ...d };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    points.length === 1
      ? ''
      : `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + chartH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + chartH).toFixed(1)} Z`;

  const active = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-48 select-none">
        <defs>
          <linearGradient id={`area-${gradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75, 1].map((f) => {
          const y = padT + chartH * (1 - f);
          return (
            <line
              key={f}
              x1={padL}
              x2={width - padR}
              y1={y}
              y2={y}
              stroke="rgb(var(--color-border))"
              strokeDasharray="3 4"
            />
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#area-${gradId})`} />}
        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {points.map((p, i) => (
          <g
            key={`${p.label}-${i}`}
            onMouseEnter={() => setHoverIdx(i)}
            onMouseLeave={() => setHoverIdx(null)}
            className="cursor-pointer"
          >
            <circle cx={p.x} cy={p.y} r={12} fill="transparent" />
            <circle
              cx={p.x}
              cy={p.y}
              r={active?.label === p.label ? 5.5 : 3.5}
              fill={strokeColor}
              stroke="rgb(var(--color-surface))"
              strokeWidth="2"
            />
            {(data.length <= 6 || i === 0 || i === data.length - 1 || i === Math.floor(data.length / 2)) && (
              <text
                x={p.x}
                y={height - 8}
                textAnchor="middle"
                fill="rgb(var(--color-ink-muted))"
                fontSize="10"
              >
                {p.label.length > 10 ? p.label.slice(-5) : p.label}
              </text>
            )}
          </g>
        ))}
      </svg>

      {active && (
        <div className="mt-1 flex items-center justify-between text-xs text-ink-secondary px-1">
          <span>
            {active.label}
          </span>
          <span className="font-semibold text-ink">{formatCurrency(active.value)}</span>
        </div>
      )}
    </div>
  );
}

export interface DonutSlice {
  label: string;
  value: number;
  subLabel?: string;
  color?: string;
}

export function MultiColorDonutChart({
  slices,
  centerTitle,
  centerValue,
  emptyMessage,
}: {
  slices: DonutSlice[];
  centerTitle: string;
  centerValue: string;
  emptyMessage: string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const nonZero = slices.filter((s) => s.value > 0);
  const total = nonZero.reduce((acc, s) => acc + s.value, 0);

  if (nonZero.length === 0 || total <= 0) {
    return <ChartEmptyState message={emptyMessage} />;
  }

  const size = 176;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 64;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;

  let offsetAcc = 0;
  const segments = nonZero.map((s, idx) => {
    const fraction = s.value / total;
    const length = fraction * circumference;
    const seg = {
      ...s,
      idx,
      color: s.color || CHART_PALETTE[idx % CHART_PALETTE.length],
      fraction,
      pct: Math.round(fraction * 1000) / 10,
      length,
      dashOffset: -offsetAcc,
    };
    offsetAcc += length;
    return seg;
  });

  const activeSeg = hovered !== null ? segments[hovered] : null;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative shrink-0">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="rgb(var(--color-surface-muted))"
            strokeWidth={strokeWidth}
          />
          {segments.map((seg, idx) => (
            <circle
              key={seg.label}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={hovered === idx ? strokeWidth + 4 : strokeWidth}
              strokeDasharray={`${Math.max(0, seg.length - 2)} ${circumference}`}
              strokeDashoffset={seg.dashOffset}
              strokeLinecap="butt"
              className="cursor-pointer transition-all duration-150"
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          <div className="text-[11px] font-medium text-ink-muted truncate max-w-[110px]">
            {activeSeg ? activeSeg.label : centerTitle}
          </div>
          <div className="text-sm font-bold text-ink mt-0.5">
            {activeSeg ? `${activeSeg.pct}%` : centerValue}
          </div>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {segments.map((seg, idx) => (
          <div
            key={seg.label}
            onMouseEnter={() => setHovered(idx)}
            onMouseLeave={() => setHovered(null)}
            className={`flex items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-xs transition ${
              hovered === idx ? 'bg-surface-muted' : ''
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: seg.color }}
              />
              <span className="truncate font-medium text-ink">{seg.label}</span>
              {seg.subLabel && (
                <span className="text-[11px] text-ink-muted shrink-0">({seg.subLabel})</span>
              )}
            </div>
            <div className="text-right shrink-0">
              <span className="font-semibold text-ink">{formatCurrency(seg.value)}</span>
              <span className="ml-1.5 text-[11px] text-ink-muted">{seg.pct}%</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HorizontalRankChart({
  items,
  emptyMessage,
}: {
  items: Array<{
    id: string;
    title: string;
    subtitle?: string;
    value: number;
    secondaryText?: string;
  }>;
  emptyMessage: string;
}) {
  if (items.length === 0) {
    return <ChartEmptyState message={emptyMessage} />;
  }

  const maxVal = Math.max(...items.map((i) => i.value), 1);

  return (
    <div className="space-y-3">
      {items.map((item, idx) => {
        const pct = Math.max(4, Math.min(100, (item.value / maxVal) * 100));
        const barColor = CHART_PALETTE[idx % CHART_PALETTE.length];
        return (
          <div key={item.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="font-medium text-ink truncate block">{item.title}</span>
                {item.subtitle && (
                  <span className="text-[11px] text-ink-muted block truncate">{item.subtitle}</span>
                )}
              </div>
              <div className="text-right shrink-0">
                <span className="font-semibold text-ink">{formatCurrency(item.value)}</span>
                {item.secondaryText && (
                  <span className="block text-[11px] text-ink-muted">{item.secondaryText}</span>
                )}
              </div>
            </div>
            <div className="h-2 w-full rounded-full bg-surface-muted overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${pct}%`, backgroundColor: barColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
