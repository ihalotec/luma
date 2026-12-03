import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Maximize2,
  MousePointerClick,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export const RICH_BLOCK_LANGUAGES = new Set([
  'chart-bar',
  'chart-multi',
  'decision-matrix',
  'diagram',
  'wireframe',
  'stats',
]);

interface BarChartItem {
  label: string;
  value: number;
  displayValue?: string;
  highlight?: boolean;
  note?: string;
}

interface BarChartSpec {
  type: 'chart-bar';
  title: string;
  subtitle?: string;
  unit?: string;
  lowerIsBetter?: boolean;
  sourceLabel?: string;
  sourceUrl?: string;
  footnote?: string;
  items: BarChartItem[];
}

interface MultiBarSeries {
  key: string;
  label: string;
  color?: 'teal' | 'indigo' | 'amber' | 'slate';
}

interface MultiBarRow {
  label: string;
  values: Record<string, number>;
}

interface MultiBarSpec {
  type: 'chart-multi';
  title?: string;
  subtitle?: string;
  maxValue?: number;
  series: MultiBarSeries[];
  rows: MultiBarRow[];
}

interface DecisionCriterion {
  id: string;
  label: string;
  weight: number;
  scores: Record<string, number>;
}

interface DecisionMatrixSpec {
  type: 'decision-matrix';
  title: string;
  subtitle?: string;
  maxScore?: number;
  options: string[];
  criteria: DecisionCriterion[];
}

interface DiagramNode {
  id: string;
  label: string;
  sublabel?: string;
  variant?: 'default' | 'highlight' | 'dashed';
  detail?: string;
}

interface DiagramPhase {
  title: string;
  caption?: string;
  layout?: 'row' | 'stack' | 'branch';
  nodes: DiagramNode[];
  footerNode?: DiagramNode;
}

interface DiagramSpec {
  type: 'diagram';
  title?: string;
  subtitle?: string;
  phases: DiagramPhase[];
}

interface WireframeRegion {
  id: string;
  label: string;
  role: 'header' | 'sidebar' | 'metric' | 'chart' | 'list' | 'cta' | 'panel';
  value?: string;
  detail: string;
  span?: 'full' | 'half' | 'third';
}

interface WireframeSpec {
  type: 'wireframe';
  title: string;
  subtitle?: string;
  device?: 'desktop' | 'mobile';
  regions: WireframeRegion[];
}

interface StatMetricItem {
  label: string;
  value: string;
  delta?: string;
  trend?: 'up' | 'down' | 'neutral';
  note?: string;
}

interface StatsSpec {
  type: 'stats';
  title?: string;
  subtitle?: string;
  items: StatMetricItem[];
}

export type RichVisualSpec =
  | BarChartSpec
  | MultiBarSpec
  | DecisionMatrixSpec
  | DiagramSpec
  | WireframeSpec
  | StatsSpec;

export function parseRichVisualSpec(
  language: string,
  rawCode: string
): { status: 'ok'; spec: RichVisualSpec } | { status: 'pending' } | { status: 'invalid' } {
  if (!RICH_BLOCK_LANGUAGES.has(language)) {
    return { status: 'invalid' };
  }
  const trimmed = rawCode.trim();
  if (!trimmed.startsWith('{')) {
    return { status: 'invalid' };
  }
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return { status: 'invalid' };
    }

    if (language === 'chart-bar' && Array.isArray(parsed.items) && parsed.items.length > 0) {
      return {
        status: 'ok',
        spec: {
          type: 'chart-bar',
          title: typeof parsed.title === 'string' ? parsed.title : 'Benchmark comparison',
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
          unit: typeof parsed.unit === 'string' ? parsed.unit : undefined,
          lowerIsBetter: Boolean(parsed.lowerIsBetter),
          sourceLabel: typeof parsed.sourceLabel === 'string' ? parsed.sourceLabel : undefined,
          sourceUrl: typeof parsed.sourceUrl === 'string' ? parsed.sourceUrl : undefined,
          footnote: typeof parsed.footnote === 'string' ? parsed.footnote : undefined,
          items: parsed.items
            .filter(
              (item): item is BarChartItem =>
                Boolean(item) &&
                typeof (item as BarChartItem).label === 'string' &&
                typeof (item as BarChartItem).value === 'number'
            )
            .slice(0, 20),
        },
      };
    }

    if (
      language === 'chart-multi' &&
      Array.isArray(parsed.series) &&
      Array.isArray(parsed.rows) &&
      parsed.series.length > 0 &&
      parsed.rows.length > 0
    ) {
      return {
        status: 'ok',
        spec: {
          type: 'chart-multi',
          title: typeof parsed.title === 'string' ? parsed.title : undefined,
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
          maxValue: typeof parsed.maxValue === 'number' ? parsed.maxValue : undefined,
          series: parsed.series as MultiBarSeries[],
          rows: parsed.rows as MultiBarRow[],
        },
      };
    }

    if (
      language === 'decision-matrix' &&
      Array.isArray(parsed.options) &&
      Array.isArray(parsed.criteria) &&
      parsed.options.length >= 2 &&
      parsed.criteria.length >= 2
    ) {
      return {
        status: 'ok',
        spec: {
          type: 'decision-matrix',
          title: typeof parsed.title === 'string' ? parsed.title : 'Interactive decision matrix',
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
          maxScore: typeof parsed.maxScore === 'number' ? parsed.maxScore : 10,
          options: parsed.options.filter((o): o is string => typeof o === 'string'),
          criteria: (parsed.criteria as DecisionCriterion[]).map((c, idx) => ({
            id: typeof c.id === 'string' ? c.id : `crit-${idx}`,
            label: typeof c.label === 'string' ? c.label : `Criterion ${idx + 1}`,
            weight: typeof c.weight === 'number' ? c.weight : 20,
            scores: c.scores && typeof c.scores === 'object' ? c.scores : {},
          })),
        },
      };
    }

    if (language === 'diagram' && Array.isArray(parsed.phases) && parsed.phases.length > 0) {
      return {
        status: 'ok',
        spec: {
          type: 'diagram',
          title: typeof parsed.title === 'string' ? parsed.title : undefined,
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
          phases: parsed.phases as DiagramPhase[],
        },
      };
    }

    if (language === 'wireframe' && Array.isArray(parsed.regions) && parsed.regions.length > 0) {
      return {
        status: 'ok',
        spec: {
          type: 'wireframe',
          title: typeof parsed.title === 'string' ? parsed.title : 'Interactive wireframe',
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
          device: parsed.device === 'mobile' ? 'mobile' : 'desktop',
          regions: parsed.regions as WireframeRegion[],
        },
      };
    }

    if (language === 'stats' && Array.isArray(parsed.items) && parsed.items.length > 0) {
      return {
        status: 'ok',
        spec: {
          type: 'stats',
          title: typeof parsed.title === 'string' ? parsed.title : undefined,
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
          items: parsed.items as StatMetricItem[],
        },
      };
    }

    return { status: 'invalid' };
  } catch {
    // Incomplete JSON while streaming should show a quiet loading state instead of flashing raw code
    if (!trimmed.endsWith('}')) {
      return { status: 'pending' };
    }
    return { status: 'invalid' };
  }
}

function isSafeExternalUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.trim().toLowerCase();
  return lower.startsWith('https://') || lower.startsWith('http://');
}

function RichCardFrame({
  title,
  subtitle,
  actions,
  children,
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white dark:border-neutral-800 dark:bg-[#191919]">
      {(title || subtitle || actions) && (
        <div className="flex flex-nowrap items-start justify-between gap-3 px-4 pt-4 pb-2 sm:px-5">
          <div className="min-w-0">
            {title && (
              <h4 className="text-[15px] font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                {title}
              </h4>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">{subtitle}</p>
            )}
          </div>
          {actions && (
            <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>
          )}
        </div>
      )}
      <div className="px-4 pb-4 sm:px-5 sm:pb-5">{children}</div>
    </div>
  );
}

function LightboxModal({
  title,
  onClose,
  zoomable = false,
  children,
}: {
  title: string;
  onClose: () => void;
  zoomable?: boolean;
  children: ReactNode;
}) {
  const [zoom, setZoom] = useState(1);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px] sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#1A1A1A]"
      >
        <div className="flex h-13 shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-neutral-200 px-4 dark:border-neutral-800">
          <span className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {title}
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {zoomable && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
                  aria-label="Zoom out"
                  title="Zoom out"
                  className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="w-11 text-center font-mono text-xs text-neutral-500 tabular-nums dark:text-neutral-400">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
                  aria-label="Zoom in"
                  title="Zoom in"
                  className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close expanded view"
              title="Close"
              className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-5 sm:p-6">
          <div
            style={zoomable ? { transform: `scale(${zoom})`, transformOrigin: 'top center' } : undefined}
            className="transition-transform duration-150"
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/* 1. Horizontal Benchmark / Bar Chart (Screenshot 1) */
function BarChartCard({ spec }: { spec: BarChartSpec }) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const maxVal = useMemo(
    () => Math.max(...spec.items.map((item) => Math.abs(item.value)), 1),
    [spec.items]
  );

  const handleCopyCsv = async () => {
    const csv = ['Label,Value', ...spec.items.map((i) => `"${i.label}",${i.value}`)].join('\n');
    try {
      await navigator.clipboard.writeText(csv);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const renderBars = () => (
    <div className="mt-2 space-y-2">
      {spec.items.map((item, idx) => {
        const pct = Math.max(4, Math.min(100, (Math.abs(item.value) / maxVal) * 100));
        const isWinner = item.highlight ?? idx === 0;
        const isSelected = selectedIdx === idx;
        const formatted =
          item.displayValue ?? `${item.value.toLocaleString()}${spec.unit ? ` ${spec.unit}` : ''}`;

        return (
          <button
            key={`${item.label}-${idx}`}
            type="button"
            onClick={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
            className={`grid w-full grid-cols-[minmax(96px,140px)_1fr_auto] items-center gap-3 rounded-lg px-2 py-1 text-left transition-colors ${
              isSelected
                ? 'bg-neutral-100 dark:bg-neutral-800/80'
                : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
            }`}
          >
            <span className="truncate text-[13px] text-neutral-800 dark:text-neutral-200">
              {item.label}
            </span>
            <div className="h-3.5 w-full overflow-hidden rounded-[4px] bg-neutral-100 dark:bg-neutral-800/70">
              <div
                style={{ width: `${pct}%` }}
                className={`h-full rounded-[4px] transition-all duration-300 ${
                  isWinner
                    ? 'bg-teal-600 dark:bg-teal-500'
                    : 'bg-slate-400/85 dark:bg-[#7D94B2]'
                }`}
              />
            </div>
            <span className="min-w-[60px] text-right font-mono text-xs text-neutral-700 tabular-nums dark:text-neutral-300">
              {formatted}
            </span>
          </button>
        );
      })}

      {selectedIdx !== null && spec.items[selectedIdx]?.note && (
        <div className="mt-2 rounded-lg border border-neutral-200/80 bg-neutral-50 px-3 py-2 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-[#222222] dark:text-neutral-300">
          <span className="font-medium text-neutral-900 dark:text-neutral-100">
            {spec.items[selectedIdx].label}:
          </span>{' '}
          {spec.items[selectedIdx].note}
        </div>
      )}

      {(spec.sourceLabel || spec.footnote) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-neutral-200/70 pt-2.5 text-[11px] text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          {spec.sourceLabel && (
            <span>
              Source:{' '}
              {isSafeExternalUrl(spec.sourceUrl) ? (
                <a
                  href={spec.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 underline decoration-dotted underline-offset-2 hover:text-neutral-900 dark:hover:text-neutral-200"
                >
                  <span>{spec.sourceLabel}</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              ) : (
                <span>{spec.sourceLabel}</span>
              )}
              .
            </span>
          )}
          {spec.footnote && <span>{spec.footnote}</span>}
        </div>
      )}
    </div>
  );

  return (
    <>
      <RichCardFrame
        title={spec.title}
        subtitle={spec.subtitle}
        actions={
          <>
            <button
              type="button"
              onClick={handleCopyCsv}
              aria-label="Copy chart data as CSV"
              title="Copy CSV"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">{copied ? 'Copied' : 'CSV'}</span>
            </button>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-label="Expand chart"
              title="Expand"
              className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </>
        }
      >
        {renderBars()}
      </RichCardFrame>

      {expanded && (
        <LightboxModal title={spec.title} onClose={() => setExpanded(false)}>
          {spec.subtitle && (
            <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">{spec.subtitle}</p>
          )}
          {renderBars()}
        </LightboxModal>
      )}
    </>
  );
}

/* 2. Multi-Series Grouped Bar Chart (Screenshot 3) */
const SERIES_COLORS: Record<string, string> = {
  teal: 'bg-teal-600 dark:bg-teal-500',
  indigo: 'bg-indigo-500 dark:bg-[#5E6AD2]',
  amber: 'bg-amber-600 dark:bg-[#D97706]',
  slate: 'bg-slate-400 dark:bg-slate-500',
};
const SERIES_COLOR_ORDER = ['teal', 'indigo', 'amber', 'slate'];

function MultiBarChartCard({ spec }: { spec: MultiBarSpec }) {
  const [expanded, setExpanded] = useState(false);

  const maxVal = useMemo(() => {
    if (spec.maxValue && spec.maxValue > 0) return spec.maxValue;
    let highest = 1;
    for (const row of spec.rows) {
      for (const s of spec.series) {
        const v = Number(row.values[s.key] ?? 0);
        if (v > highest) highest = v;
      }
    }
    return highest;
  }, [spec]);

  const renderContent = () => (
    <div>
      {/* Legend */}
      <div className="mb-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-300">
        {spec.series.map((s, idx) => {
          const colorKey = s.color ?? SERIES_COLOR_ORDER[idx % SERIES_COLOR_ORDER.length];
          return (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className={`h-2.5 w-2.5 rounded-[3px] ${SERIES_COLORS[colorKey] ?? SERIES_COLORS.teal}`} />
              <span>{s.label}</span>
            </span>
          );
        })}
      </div>

      <div className="space-y-3.5">
        {spec.rows.map((row) => (
          <div
            key={row.label}
            className="grid grid-cols-[minmax(96px,136px)_1fr] items-center gap-3"
          >
            <span className="text-[13px] font-medium leading-snug text-neutral-800 dark:text-neutral-200">
              {row.label}
            </span>
            <div className="space-y-1.5">
              {spec.series.map((s, idx) => {
                const rawVal = Number(row.values[s.key] ?? 0);
                const pct = Math.max(4, Math.min(100, (rawVal / maxVal) * 100));
                const colorKey = s.color ?? SERIES_COLOR_ORDER[idx % SERIES_COLOR_ORDER.length];
                return (
                  <div key={s.key} className="flex items-center gap-2.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full rounded-full ${SERIES_COLORS[colorKey] ?? SERIES_COLORS.teal}`}
                      />
                    </div>
                    <span className="w-7 text-right font-mono text-[11px] text-neutral-500 tabular-nums dark:text-neutral-400">
                      {rawVal}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <RichCardFrame
        title={spec.title ?? 'Capability comparison'}
        subtitle={spec.subtitle}
        actions={
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand comparison chart"
            title="Expand"
            className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        }
      >
        {renderContent()}
      </RichCardFrame>

      {expanded && (
        <LightboxModal title={spec.title ?? 'Capability comparison'} onClose={() => setExpanded(false)}>
          {renderContent()}
        </LightboxModal>
      )}
    </>
  );
}

/* 3. Interactive Weighted Decision Matrix (Screenshot 2) */
function DecisionMatrixCard({ spec }: { spec: DecisionMatrixSpec }) {
  const initialWeights = useMemo(
    () =>
      Object.fromEntries(spec.criteria.map((c) => [c.id, Math.max(0, c.weight)])),
    [spec.criteria]
  );
  const [weights, setWeights] = useState<Record<string, number>>(initialWeights);
  const [expanded, setExpanded] = useState(false);

  const normalized = useMemo(() => {
    const sum = Object.values(weights).reduce((acc, w) => acc + w, 0);
    const divisor = sum > 0 ? sum : spec.criteria.length;
    return Object.fromEntries(
      spec.criteria.map((c) => [c.id, ((sum > 0 ? weights[c.id] ?? 0 : 1) / divisor) * 100])
    );
  }, [weights, spec.criteria]);

  const ranked = useMemo(() => {
    return spec.options
      .map((option) => {
        const score = spec.criteria.reduce((acc, crit) => {
          const w = (normalized[crit.id] ?? 0) / 100;
          const s = Number(crit.scores[option] ?? 0);
          return acc + w * s;
        }, 0);
        return { option, score };
      })
      .sort((a, b) => b.score - a.score);
  }, [spec.options, spec.criteria, normalized]);

  const maxScore = spec.maxScore ?? 10;

  const renderMatrix = () => (
    <div className="space-y-5 pt-1">
      {/* Interactive weight sliders */}
      <div className="space-y-3.5">
        {spec.criteria.map((crit) => {
          const pct = normalized[crit.id] ?? 0;
          return (
            <div key={crit.id}>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label
                  htmlFor={`slider-${spec.title}-${crit.id}`}
                  className="font-medium text-neutral-800 dark:text-neutral-200"
                >
                  {crit.label}
                </label>
                <span className="font-mono font-semibold text-neutral-900 tabular-nums dark:text-neutral-100">
                  {pct.toFixed(1)}%
                </span>
              </div>
              <input
                id={`slider-${spec.title}-${crit.id}`}
                type="range"
                min={0}
                max={100}
                step={5}
                value={weights[crit.id] ?? 0}
                onChange={(e) =>
                  setWeights((prev) => ({ ...prev, [crit.id]: Number(e.target.value) }))
                }
                className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-neutral-200 accent-teal-700 dark:bg-neutral-700 dark:accent-teal-400"
              />
            </div>
          );
        })}
      </div>

      {/* Criteria Scores Table */}
      <div className="overflow-x-auto border-t border-neutral-200/80 pt-3 dark:border-neutral-800">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead>
            <tr className="border-b border-neutral-200/80 text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              <th className="py-2 pr-3 text-left font-medium">Criteria</th>
              {spec.options.map((opt) => (
                <th key={opt} className="px-2 py-2 text-right font-medium">
                  {opt}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spec.criteria.map((crit) => (
              <tr
                key={crit.id}
                className="border-b border-neutral-200/60 last:border-b-0 dark:border-neutral-800/70"
              >
                <td className="py-2 pr-3 text-neutral-700 dark:text-neutral-300">{crit.label}</td>
                {spec.options.map((opt) => (
                  <td
                    key={opt}
                    className="px-2 py-2 text-right font-mono text-neutral-800 dark:text-neutral-200"
                  >
                    {crit.scores[opt] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Ranked Decision Result */}
      <div className="border-t border-neutral-200/80 pt-3.5 dark:border-neutral-800">
        <p className="mb-2.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
          Decision result
        </p>
        <div className="space-y-2.5">
          {ranked.map((entry, idx) => {
            const widthPct = Math.max(4, Math.min(100, (entry.score / maxScore) * 100));
            return (
              <div key={entry.option}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium text-neutral-900 dark:text-neutral-100">
                    {idx + 1}. {entry.option}
                  </span>
                  <span className="font-mono font-semibold text-neutral-800 tabular-nums dark:text-neutral-200">
                    {entry.score.toFixed(2)} / {maxScore}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <div
                    style={{ width: `${widthPct}%` }}
                    className={`h-full rounded-full transition-all duration-200 ${
                      idx === 0
                        ? 'bg-teal-600 dark:bg-teal-500'
                        : 'bg-slate-400/80 dark:bg-neutral-600'
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <RichCardFrame
        title={spec.title}
        subtitle={spec.subtitle ?? 'Adjust criterion weights to recalculate rankings live.'}
        actions={
          <>
            <button
              type="button"
              onClick={() => setWeights(initialWeights)}
              aria-label="Reset weights"
              title="Reset weights"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-label="Expand decision matrix"
              title="Expand"
              className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </>
        }
      >
        {renderMatrix()}
      </RichCardFrame>

      {expanded && (
        <LightboxModal title={spec.title} onClose={() => setExpanded(false)}>
          {renderMatrix()}
        </LightboxModal>
      )}
    </>
  );
}

/* 4. Clickable Multi-Phase Architecture / Flow Diagram (Screenshots 4, 7, 8) */
function ArchitectureDiagramCard({ spec }: { spec: DiagramSpec }) {
  const [selectedNode, setSelectedNode] = useState<DiagramNode | null>(null);
  const [expanded, setExpanded] = useState(false);

  const nodeStyle = (node: DiagramNode, isSelected: boolean) => {
    const base =
      'flex min-w-[120px] flex-col items-center justify-center rounded-xl px-4 py-3 text-center transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700';
    if (node.variant === 'highlight') {
      return `${base} border ${
        isSelected
          ? 'border-emerald-500 bg-emerald-500/15 ring-2 ring-emerald-500/30 dark:bg-emerald-950/50'
          : 'border-emerald-600/80 bg-emerald-50/70 hover:bg-emerald-50 dark:border-emerald-500/80 dark:bg-[#11241B] dark:hover:bg-[#152E22]'
      }`;
    }
    if (node.variant === 'dashed') {
      return `${base} border border-dashed ${
        isSelected
          ? 'border-teal-600 bg-neutral-100 ring-2 ring-teal-600/25 dark:border-teal-400 dark:bg-neutral-800'
          : 'border-neutral-400/80 bg-neutral-50/60 hover:border-neutral-500 dark:border-neutral-600 dark:bg-[#1F1F1F] dark:hover:border-neutral-500'
      }`;
    }
    return `${base} border ${
      isSelected
        ? 'border-teal-700 bg-teal-50/50 ring-2 ring-teal-700/20 dark:border-teal-400 dark:bg-[#232A2A]'
        : 'border-neutral-300 bg-neutral-50/80 hover:border-neutral-400 dark:border-neutral-700 dark:bg-[#222222] dark:hover:border-neutral-500'
    }`;
  };

  const renderPhases = () => (
    <div className="divide-y divide-neutral-200/80 dark:divide-neutral-800">
      {spec.phases.map((phase, pIdx) => (
        <div key={`${phase.title}-${pIdx}`} className="py-4 first:pt-1 last:pb-0">
          <p className="mb-3 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            {phase.title}
          </p>

          {phase.layout === 'stack' ? (
            <div className="mx-auto flex max-w-sm flex-col items-center gap-1.5">
              {phase.nodes.map((node, nIdx) => {
                const isSelected = selectedNode?.id === node.id;
                return (
                  <div key={node.id} className="flex w-full flex-col items-center">
                    <button
                      type="button"
                      onClick={() => setSelectedNode((prev) => (prev?.id === node.id ? null : node))}
                      className={`w-full ${nodeStyle(node, isSelected)}`}
                    >
                      <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        {node.label}
                      </span>
                      {node.sublabel && (
                        <span className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                          {node.sublabel}
                        </span>
                      )}
                    </button>
                    {nIdx < phase.nodes.length - 1 && (
                      <ArrowDown className="my-1 h-4 w-4 text-neutral-400 dark:text-neutral-500" />
                    )}
                  </div>
                );
              })}
            </div>
          ) : phase.layout === 'branch' && phase.nodes.length >= 3 ? (
            <div className="flex flex-col items-center gap-2">
              {/* Top entry node */}
              <button
                type="button"
                onClick={() =>
                  setSelectedNode((prev) => (prev?.id === phase.nodes[0].id ? null : phase.nodes[0]))
                }
                className={`w-full max-w-xs ${nodeStyle(
                  phase.nodes[0],
                  selectedNode?.id === phase.nodes[0].id
                )}`}
              >
                <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  {phase.nodes[0].label}
                </span>
                {phase.nodes[0].sublabel && (
                  <span className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                    {phase.nodes[0].sublabel}
                  </span>
                )}
              </button>
              <ArrowDown className="h-4 w-4 text-neutral-400 dark:text-neutral-500" />
              {/* Branched parallel nodes */}
              <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                {phase.nodes.slice(1).map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setSelectedNode((prev) => (prev?.id === node.id ? null : node))}
                    className={nodeStyle(node, selectedNode?.id === node.id)}
                  >
                    <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      {node.label}
                    </span>
                    {node.sublabel && (
                      <span className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        {node.sublabel}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 sm:flex-row sm:flex-nowrap">
              {phase.nodes.map((node, nIdx) => {
                const isSelected = selectedNode?.id === node.id;
                return (
                  <div
                    key={node.id}
                    className="flex w-full flex-col items-center gap-2 sm:w-auto sm:flex-1 sm:flex-row"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedNode((prev) => (prev?.id === node.id ? null : node))}
                      className={`w-full flex-1 ${nodeStyle(node, isSelected)}`}
                    >
                      <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        {node.label}
                      </span>
                      {node.sublabel && (
                        <span className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                          {node.sublabel}
                        </span>
                      )}
                    </button>
                    {nIdx < phase.nodes.length - 1 && (
                      <>
                        <ArrowDown className="h-4 w-4 shrink-0 text-neutral-400 sm:hidden dark:text-neutral-500" />
                        <ArrowRight className="hidden h-4 w-4 shrink-0 text-neutral-400 sm:block dark:text-neutral-500" />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {phase.footerNode && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={() =>
                  setSelectedNode((prev) =>
                    prev?.id === phase.footerNode!.id ? null : phase.footerNode!
                  )
                }
                className={`w-full max-w-sm ${nodeStyle(
                  phase.footerNode,
                  selectedNode?.id === phase.footerNode.id
                )}`}
              >
                <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  {phase.footerNode.label}
                </span>
                {phase.footerNode.sublabel && (
                  <span className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                    {phase.footerNode.sublabel}
                  </span>
                )}
              </button>
            </div>
          )}

          {phase.caption && (
            <p className="mt-2.5 text-xs text-neutral-500 dark:text-neutral-400">{phase.caption}</p>
          )}
        </div>
      ))}

      {/* Clickable node inspector bar */}
      {selectedNode ? (
        <div className="pt-3">
          <div className="flex items-start justify-between gap-3 rounded-xl border border-teal-700/30 bg-teal-50/40 px-3.5 py-2.5 text-xs dark:border-teal-400/30 dark:bg-teal-950/20">
            <div className="min-w-0">
              <p className="font-semibold text-neutral-900 dark:text-neutral-100">
                {selectedNode.label}
                {selectedNode.sublabel ? ` — ${selectedNode.sublabel}` : ''}
              </p>
              <p className="mt-0.5 leading-relaxed text-neutral-600 dark:text-neutral-300">
                {selectedNode.detail ||
                  'Click any other component in this diagram to compare responsibilities.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedNode(null)}
              aria-label="Clear node selection"
              className="rounded p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 pt-3 text-[11px] text-neutral-400 dark:text-neutral-500">
          <MousePointerClick className="h-3.5 w-3.5" />
          <span>Click any node to inspect details, or expand to zoom.</span>
        </div>
      )}
    </div>
  );

  return (
    <>
      <RichCardFrame
        title={spec.title ?? 'Architecture flow'}
        subtitle={spec.subtitle}
        actions={
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand interactive diagram"
            title="Expand & zoom"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Expand</span>
          </button>
        }
      >
        {renderPhases()}
      </RichCardFrame>

      {expanded && (
        <LightboxModal
          title={spec.title ?? 'Architecture flow'}
          onClose={() => setExpanded(false)}
          zoomable
        >
          {renderPhases()}
        </LightboxModal>
      )}
    </>
  );
}

/* 5. Clickable Interactive UI Wireframe */
function InteractiveWireframeCard({ spec }: { spec: WireframeSpec }) {
  const [selectedId, setSelectedId] = useState<string>(spec.regions[0]?.id ?? '');
  const [expanded, setExpanded] = useState(false);

  const selectedRegion =
    spec.regions.find((r) => r.id === selectedId) ?? spec.regions[0] ?? null;

  const renderWireframe = () => (
    <div className="space-y-3">
      {/* Device Wireframe Chrome */}
      <div
        className={`mx-auto overflow-hidden rounded-xl border border-neutral-300/90 bg-neutral-50 dark:border-neutral-700 dark:bg-[#141414] ${
          spec.device === 'mobile' ? 'max-w-[320px]' : 'w-full'
        }`}
      >
        {/* Minimal Window Bar */}
        <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-100/90 px-3 py-2 dark:border-neutral-800 dark:bg-[#1E1E1E]">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-neutral-300 dark:bg-neutral-600" />
            <span className="h-2 w-2 rounded-full bg-neutral-300 dark:bg-neutral-600" />
            <span className="h-2 w-2 rounded-full bg-neutral-300 dark:bg-neutral-600" />
          </div>
          <span className="font-mono text-[10px] text-neutral-500 dark:text-neutral-400">
            {spec.device === 'mobile' ? 'Mobile Wireframe' : 'Interactive Wireframe'}
          </span>
          <span className="w-6" />
        </div>

        {/* Clickable Region Grid */}
        <div className="grid grid-cols-6 gap-2.5 p-3">
          {spec.regions.map((region) => {
            const isSelected = region.id === selectedRegion?.id;
            const colSpan =
              region.span === 'full' || region.role === 'header'
                ? 'col-span-6'
                : region.span === 'third'
                  ? 'col-span-6 sm:col-span-2'
                  : 'col-span-6 sm:col-span-3';

            return (
              <button
                key={region.id}
                type="button"
                onClick={() => setSelectedId(region.id)}
                className={`${colSpan} flex flex-col justify-between rounded-lg border p-3 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-700 ${
                  isSelected
                    ? 'border-teal-700 bg-teal-50/60 ring-1 ring-teal-700/30 dark:border-teal-400 dark:bg-teal-950/30 dark:ring-teal-400/30'
                    : 'border-dashed border-neutral-300 bg-white hover:border-neutral-400 dark:border-neutral-700 dark:bg-[#1D1D1D] dark:hover:border-neutral-500'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    {region.label}
                  </span>
                  <span className="font-mono text-[10px] tracking-wide text-neutral-400 uppercase dark:text-neutral-500">
                    {region.role}
                  </span>
                </div>

                {/* Visual wireframe cue per role */}
                {region.role === 'chart' ? (
                  <div className="mt-2.5 flex h-10 items-end gap-1.5 px-1">
                    {[38, 62, 48, 84, 70, 92, 58, 76].map((h, i) => (
                      <div
                        key={i}
                        style={{ height: `${h}%` }}
                        className={`flex-1 rounded-t-[2px] ${
                          isSelected
                            ? 'bg-teal-600/60 dark:bg-teal-400/60'
                            : 'bg-neutral-200 dark:bg-neutral-700'
                        }`}
                      />
                    ))}
                  </div>
                ) : region.role === 'metric' ? (
                  <p className="mt-2 font-mono text-lg font-semibold text-neutral-900 tabular-nums dark:text-neutral-100">
                    {region.value || '—'}
                  </p>
                ) : region.role === 'cta' ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="h-2 w-2/3 rounded bg-neutral-200 dark:bg-neutral-700" />
                    <span className="rounded-md bg-neutral-900 px-2.5 py-1 text-[10px] font-medium text-white dark:bg-white dark:text-neutral-950">
                      {region.value || 'Action'}
                    </span>
                  </div>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    <div className="h-1.5 w-4/5 rounded bg-neutral-200/90 dark:bg-neutral-700/80" />
                    <div className="h-1.5 w-3/5 rounded bg-neutral-200/60 dark:bg-neutral-800" />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Component Specification */}
      {selectedRegion && (
        <div className="rounded-xl border border-neutral-200/90 bg-neutral-50/80 px-3.5 py-2.5 text-xs dark:border-neutral-800 dark:bg-[#222222]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-neutral-900 dark:text-neutral-100">
              {selectedRegion.label}
            </span>
            <span className="font-mono text-[10px] text-teal-700 uppercase dark:text-teal-400">
              Selected · {selectedRegion.role}
            </span>
          </div>
          <p className="mt-1 leading-relaxed text-neutral-600 dark:text-neutral-300">
            {selectedRegion.detail}
          </p>
        </div>
      )}
    </div>
  );

  return (
    <>
      <RichCardFrame
        title={spec.title}
        subtitle={spec.subtitle ?? 'Click any wireframe block to inspect behavior and component specs.'}
        actions={
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand interactive wireframe"
            title="Expand"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Expand</span>
          </button>
        }
      >
        {renderWireframe()}
      </RichCardFrame>

      {expanded && (
        <LightboxModal title={spec.title} onClose={() => setExpanded(false)}>
          {renderWireframe()}
        </LightboxModal>
      )}
    </>
  );
}

/* 6. Clean KPI Statistics Grid */
function StatsGridCard({ spec }: { spec: StatsSpec }) {
  return (
    <RichCardFrame title={spec.title} subtitle={spec.subtitle}>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {spec.items.map((item, idx) => (
          <div
            key={`${item.label}-${idx}`}
            className="rounded-xl border border-neutral-200/80 bg-neutral-50/70 p-3 dark:border-neutral-800 dark:bg-[#222222]"
          >
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              {item.label}
            </p>
            <p className="mt-1 font-display text-lg font-semibold tracking-tight text-neutral-900 tabular-nums dark:text-neutral-100">
              {item.value}
            </p>
            {(item.delta || item.note) && (
              <p
                className={`mt-0.5 text-[11px] tabular-nums ${
                  item.trend === 'up'
                    ? 'text-teal-700 dark:text-teal-400'
                    : item.trend === 'down'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {item.delta ? item.delta : item.note}
              </p>
            )}
          </div>
        ))}
      </div>
    </RichCardFrame>
  );
}

export function RichVisualBlock({ spec }: { spec: RichVisualSpec }) {
  switch (spec.type) {
    case 'chart-bar':
      return <BarChartCard spec={spec} />;
    case 'chart-multi':
      return <MultiBarChartCard spec={spec} />;
    case 'decision-matrix':
      return <DecisionMatrixCard spec={spec} />;
    case 'diagram':
      return <ArchitectureDiagramCard spec={spec} />;
    case 'wireframe':
      return <InteractiveWireframeCard spec={spec} />;
    case 'stats':
      return <StatsGridCard spec={spec} />;
  }
}
