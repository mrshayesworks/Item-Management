import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  type ChartConfiguration,
  type Plugin,
  type TooltipModel,
} from 'chart.js';
import { AlertTriangle, BarChart3, CheckCircle2, Info, Table2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/i18n';
import { Card } from './Display';
import { SegmentedControl } from './Form';

Chart.register(BarController, BarElement, CategoryScale, Filler, LineController, LineElement, LinearScale, PointElement, Tooltip);

/** Categorical colors in their fixed, colour-blind-checked order (never cycled). */
export const SERIES = {
  blue: '#257de0',
  orange: '#f47230',
  aqua: '#00b894',
  yellow: '#f2a600',
  magenta: '#ee7fac',
  green: '#008a17',
  violet: '#6a4ce2',
  red: '#ec4647',
} as const;

const INK_2 = '#666666';
const GRID = '#e7e7e7';
const AXIS = '#c2c2c2';
const FONT = '"Inter Variable", Inter, "Segoe UI", Tahoma, sans-serif';

/** The font list of the active language (CSS variable --font-sans in index.css), so axis labels match the page. */
function pageFont(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() || FONT;
}

/** Chart text grows with the text size of the program (Settings → Appearance): 11 px at the normal size. */
function tickSize(): number {
  const page = parseFloat(getComputedStyle(document.documentElement).fontSize) || 15;
  return Math.round((11 * page) / 15);
}

Chart.defaults.font.family = FONT;
Chart.defaults.color = INK_2;

function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export interface ChartSeries {
  label: string;
  values: number[];
  color: string;
  /** Light wash under a line (single-series trend). */
  area?: boolean;
}

// Vertical hairline at the hovered position on line charts.
const crosshair: Plugin = {
  id: 'imCrosshair',
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements() ?? [];
    if (!active.length || (chart.config as ChartConfiguration).type !== 'line') return;
    const x = active[0].element.x;
    const { top, bottom } = chart.chartArea;
    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.lineWidth = 1;
    ctx.strokeStyle = AXIS;
    ctx.stroke();
    ctx.restore();
  },
};

/** HTML tooltip: value first (strong), series name second, with a short line key. Built with textContent. */
function htmlTooltip(format: (v: number) => string, horizontal: boolean) {
  return (context: { chart: Chart; tooltip: TooltipModel<'bar' | 'line'> }) => {
    const { chart, tooltip } = context;
    const host = chart.canvas.parentElement;
    if (!host) return;
    let el = host.querySelector<HTMLDivElement>('.im-chart-tip');
    if (!el) {
      el = document.createElement('div');
      el.className = 'im-chart-tip';
      host.appendChild(el);
    }
    if (tooltip.opacity === 0) {
      el.style.opacity = '0';
      return;
    }
    el.replaceChildren();
    const title = document.createElement('div');
    title.className = 'im-chart-tip-title';
    title.textContent = tooltip.title?.[0] ?? '';
    el.appendChild(title);
    for (const dp of tooltip.dataPoints) {
      const row = document.createElement('div');
      row.className = 'im-chart-tip-row';
      const key = document.createElement('span');
      key.className = 'im-chart-tip-key';
      const ds = dp.dataset as { borderColor?: unknown; backgroundColor?: unknown };
      key.style.background = String(typeof ds.borderColor === 'string' && ds.borderColor ? ds.borderColor : ds.backgroundColor);
      const value = document.createElement('span');
      value.className = 'im-chart-tip-value';
      value.textContent = format((horizontal ? dp.parsed.x : dp.parsed.y) ?? 0);
      const label = document.createElement('span');
      label.className = 'im-chart-tip-label';
      label.textContent = dp.dataset.label ?? '';
      row.append(key, value, label);
      el.appendChild(row);
    }
    el.style.opacity = '1';
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = tooltip.caretX + 14;
    if (left + w > host.clientWidth) left = tooltip.caretX - w - 14;
    let top = tooltip.caretY - h / 2;
    top = Math.max(0, Math.min(top, host.clientHeight - h));
    el.style.left = `${Math.max(0, left)}px`;
    el.style.top = `${top}px`;
  };
}

interface ChartViewProps {
  type: 'line' | 'bar';
  labels: string[];
  series: ChartSeries[];
  format: (value: number) => string;
  axisFormat?: (value: number) => string;
  horizontal?: boolean;
  height?: number;
  ariaLabel?: string;
}

export function ChartView({ type, labels, series, format, axisFormat, horizontal = false, height = 260, ariaLabel }: ChartViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const formatRef = useRef(format);
  formatRef.current = format;
  const axisRef = useRef(axisFormat ?? format);
  axisRef.current = axisFormat ?? format;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const dense = labels.length > 24;
    const datasets = series.map((s) =>
      type === 'line'
        ? {
            type: 'line' as const,
            label: s.label,
            data: s.values,
            borderColor: s.color,
            backgroundColor: withAlpha(s.color, 0.1),
            fill: s.area ? 'origin' : false,
            borderWidth: 2,
            borderCapStyle: 'round' as const,
            borderJoinStyle: 'round' as const,
            tension: 0.25,
            cubicInterpolationMode: 'monotone' as const,
            pointRadius: dense ? 0 : 4,
            pointHoverRadius: 5,
            pointHitRadius: 14,
            pointBackgroundColor: s.color,
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2,
          }
        : {
            type: 'bar' as const,
            label: s.label,
            data: s.values,
            backgroundColor: s.color,
            hoverBackgroundColor: withAlpha(s.color, 0.8),
            borderRadius: 4,
            borderSkipped: 'start' as const,
            maxBarThickness: 24,
            categoryPercentage: 0.72,
            barPercentage: 0.86,
          },
    );
    const valueAxis = {
      beginAtZero: true,
      grid: { color: GRID, lineWidth: 1, drawTicks: false },
      border: { display: false },
      ticks: { color: INK_2, padding: 8, maxTicksLimit: 6, font: { size: tickSize() }, callback: (v: string | number) => axisRef.current(Number(v)) },
    };
    const categoryAxis = {
      grid: { display: false },
      border: { color: AXIS },
      ticks: { color: INK_2, maxRotation: 0, autoSkip: true, autoSkipPadding: 14, font: { size: tickSize() } },
    };
    Chart.defaults.font.family = pageFont();
    const chart = new Chart(canvas, {
      type,
      data: { labels, datasets: datasets as never },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        indexAxis: horizontal ? 'y' : 'x',
        layout: { padding: { top: 6, right: 8 } },
        interaction: { mode: 'index', intersect: false, axis: horizontal ? 'y' : 'x' },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false, external: htmlTooltip((v) => formatRef.current(v), horizontal) as never },
        },
        scales: horizontal ? { x: valueAxis, y: categoryAxis } : { x: categoryAxis, y: valueAxis },
      },
      plugins: [crosshair],
    });
    return () => chart.destroy();
  }, [type, labels, series, horizontal]);

  const empty = series.every((s) => s.values.every((v) => !v));
  const t = useT();
  return (
    <div className="relative" style={{ height }}>
      <canvas ref={canvasRef} role="img" aria-label={ariaLabel ?? 'Chart'} />
      {empty && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-white/90 px-3 py-1 text-sm text-slate-500 ring-1 ring-slate-200">{t('No data in this period')}</span>
        </div>
      )}
    </div>
  );
}

export function ChartLegend({ series, type }: { series: ChartSeries[]; type: 'line' | 'bar' }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1.5">
      {series.map((s) => (
        <span key={s.label} className="inline-flex items-center gap-2 text-sm text-slate-600">
          {type === 'line' ? (
            <span className="h-0.5 w-4 rounded-full" style={{ background: s.color }} />
          ) : (
            <span className="h-3 w-3 rounded-[3px]" style={{ background: s.color }} />
          )}
          {s.label}
        </span>
      ))}
    </div>
  );
}

function ChartTable({ labels, series, format, firstColumn }: { labels: string[]; series: ChartSeries[]; format: (v: number) => string; firstColumn: string }) {
  return (
    <div className="max-h-[300px] overflow-auto rounded-xl border border-slate-200">
      <table className="table-base">
        <thead className="sticky top-0">
          <tr>
            <th>{firstColumn}</th>
            {series.map((s) => (
              <th key={s.label} className="text-right">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((label, i) => (
            <tr key={`${label}-${i}`}>
              <td className="whitespace-nowrap">{label}</td>
              {series.map((s) => (
                <td key={s.label} className="num">
                  {format(s.values[i] ?? 0)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A chart in a card, with its legend and a "Table" view of the same numbers. */
export function ChartCard({
  title,
  subtitle,
  type,
  labels,
  series,
  format,
  axisFormat,
  horizontal,
  height,
  footnote,
  firstColumn,
  className,
  extraActions,
}: ChartViewProps & {
  title: ReactNode;
  subtitle?: ReactNode;
  footnote?: ReactNode;
  firstColumn?: string;
  className?: string;
  extraActions?: ReactNode;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const t = useT();
  return (
    <Card
      title={title}
      subtitle={subtitle}
      className={className}
      actions={
        <>
          {extraActions}
          <SegmentedControl
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: 'chart', label: t('Chart'), icon: BarChart3 },
              { value: 'table', label: t('Table'), icon: Table2 },
            ]}
          />
        </>
      }
    >
      {view === 'chart' ? (
        <>
          {series.length > 1 && <ChartLegend series={series} type={type} />}
          <ChartView
            type={type}
            labels={labels}
            series={series}
            format={format}
            axisFormat={axisFormat}
            horizontal={horizontal}
            height={height}
            ariaLabel={typeof title === 'string' ? title : undefined}
          />
        </>
      ) : (
        <ChartTable labels={labels} series={series} format={format} firstColumn={firstColumn ?? t('Period')} />
      )}
      {footnote && <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500"><Info size={13} className="mt-0.5 shrink-0" />{footnote}</p>}
    </Card>
  );
}

/** Ranked horizontal bars (one hue, largest first) with the value printed at the end of each bar. */
export function RankedBars({
  items,
  format,
  color = SERIES.blue,
  emptyText,
}: {
  items: { key: string | number; label: string; value: number; sub?: string; onClick?: () => void }[];
  format: (v: number) => string;
  color?: string;
  emptyText?: string;
}) {
  const t = useT();
  if (!items.length) return <p className="py-6 text-center text-sm text-slate-500">{emptyText ?? t('Nothing to show for this period.')}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li
          key={item.key}
          className={cn('grid grid-cols-[minmax(0,10rem)_1fr] items-center gap-3', item.onClick && 'cursor-pointer')}
          onClick={item.onClick}
          title={`${item.label}: ${format(item.value)}`}
        >
          <div className="min-w-0">
            <div className="truncate text-sm text-slate-700">{item.label}</div>
            {item.sub && <div className="truncate text-xs text-slate-400">{item.sub}</div>}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <div
              className="h-3.5 rounded-r-[4px] transition-all"
              style={{ width: `${Math.max(1, (item.value / max) * 78)}%`, background: color }}
            />
            <span className="whitespace-nowrap text-sm font-medium tabular-nums text-slate-700">{format(item.value)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Thin segmented bar: one whole split into parts (no text on the bar; the figures are listed beside it). */
export function SegmentedBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  if (!total) return <div className="h-2 rounded-full bg-slate-100" />;
  return (
    <div className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(', ')}>
      {parts
        .filter((p) => p.value > 0)
        .map((p) => (
          <div key={p.label} title={`${p.label}: ${Math.round((p.value / total) * 100)}%`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
        ))}
    </div>
  );
}

/**
 * Food cost meter: the share of sales spent on food, against the usual restaurant range.
 * Severity is shown with an icon and words, not color alone.
 */
export function FoodCostMeter({ ratio, low, high }: { ratio: number | null; low: number; high: number }) {
  const t = useT();
  if (ratio === null) return <p className="text-sm text-slate-500">{t('No sales in this period yet.')}</p>;
  const pct = Math.max(0, ratio);
  const scaleMax = Math.max(0.6, pct * 1.1);
  const state = pct <= high ? 'good' : pct <= high + 0.05 ? 'warning' : 'critical';
  const fill = state === 'good' ? SERIES.blue : state === 'warning' ? '#fbb315' : '#dc3c3d';
  const Icon = state === 'good' ? CheckCircle2 : AlertTriangle;
  const text =
    pct < low
      ? t('Below the usual range: very good, or some purchases are not linked to this service.')
      : state === 'good'
        ? t('Within the usual range for restaurants.')
        : state === 'warning'
          ? t('A little above the usual range. Check prices and waste.')
          : t('Well above the usual range. Check prices, portions and waste.');
  return (
    <div>
      <div className="relative h-2.5 w-full rounded-full" style={{ background: '#cce3fd' }}>
        <div
          className="absolute inset-y-0 rounded-full bg-white/70 ring-1 ring-inset ring-slate-300"
          style={{ left: `${(low / scaleMax) * 100}%`, width: `${((high - low) / scaleMax) * 100}%` }}
          title={t('Usual range {low}–{high}%', { low: Math.round(low * 100), high: Math.round(high * 100) })}
        />
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (pct / scaleMax) * 100)}%`, background: fill }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-slate-400">
        <span>0%</span>
        <span>{t('usual {low}–{high}%', { low: Math.round(low * 100), high: Math.round(high * 100) })}</span>
        <span>{Math.round(scaleMax * 100)}%</span>
      </div>
      <p className={cn('mt-2 flex items-start gap-1.5 text-sm', state === 'good' ? 'text-slate-600' : 'text-amber-800')}>
        <Icon size={16} className={cn('mt-0.5 shrink-0', state === 'good' ? 'text-emerald-600' : state === 'warning' ? 'text-amber-500' : 'text-rose-600')} />
        {text}
      </p>
    </div>
  );
}
