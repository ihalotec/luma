import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  Loader2,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { ActivityStep, ChatStreamStatus, SearchReference } from '../types/chat';

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim().toLowerCase();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
}

function formatDuration(ms?: number): string {
  if (!ms || ms < 500) return '0.5s';
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) {
    return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

interface AssistantMetaBlocksProps {
  messageId: string;
  thinkingDurationMs?: number;
  startedAt?: number;
  activitySteps?: ActivityStep[];
  searchQueries?: string[];
  references?: SearchReference[];
  isStreaming: boolean;
  hasAnswerContent: boolean;
  streamStatus?: ChatStreamStatus;
  expanded: boolean;
  onToggleExpanded: () => void;
  sourcesOpen?: boolean;
  onSelectSource?: (ref: SearchReference) => void;
  onOpenSourcesPanel?: () => void;
}

export function AssistantMetaBlocks({
  messageId,
  thinkingDurationMs,
  startedAt,
  activitySteps,
  searchQueries,
  references,
  isStreaming,
  hasAnswerContent,
  streamStatus,
  expanded,
  onToggleExpanded,
  sourcesOpen = false,
  onSelectSource,
  onOpenSourcesPanel,
}: AssistantMetaBlocksProps) {
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(() =>
    startedAt ? Math.max(0, Date.now() - startedAt) : 0
  );

  const safeRefs = (references ?? []).filter((r) => isSafeHttpUrl(r.url));
  const queries = (searchQueries ?? []).filter((q) => q.trim().length > 0);
  const steps = activitySteps ?? [];
  const isActivelyWorking =
    isStreaming && (!hasAnswerContent || steps.some((step) => step.status === 'running'));

  useEffect(() => {
    if (!isActivelyWorking) return;
    const anchor = startedAt ?? Date.now();
    const tick = () => setLiveElapsedMs(Math.max(0, Date.now() - anchor));
    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [isActivelyWorking, startedAt]);

  const resolvedStatus: ChatStreamStatus =
    streamStatus ??
    (isStreaming
      ? 'streaming'
      : steps.some((s) => s.status === 'failed')
        ? 'failed'
        : steps.some((s) => s.status === 'interrupted')
          ? 'interrupted'
          : steps.some((s) => s.status === 'stopped')
            ? 'stopped'
            : 'done');

  const hasProcessMeta =
    steps.length > 0 ||
    isActivelyWorking ||
    typeof thinkingDurationMs === 'number' ||
    resolvedStatus === 'stopped' ||
    resolvedStatus === 'interrupted' ||
    resolvedStatus === 'failed';

  const showSourcesBlock = safeRefs.length > 0 || (queries.length > 0 && !expanded);

  if (!hasProcessMeta && !showSourcesBlock) {
    return null;
  }

  const runningStep = [...steps].reverse().find((s) => s.status === 'running');
  const displayDurationMs = isActivelyWorking
    ? liveElapsedMs
    : (thinkingDurationMs ?? (startedAt && liveElapsedMs > 0 ? liveElapsedMs : undefined));

  let summaryLabel = 'Completed';
  if (isActivelyWorking) {
    summaryLabel =
      runningStep?.label ||
      (queries.length > 0
        ? `Searching · ${queries.length} ${queries.length === 1 ? 'query' : 'queries'}`
        : 'Preparing answer');
  } else if (resolvedStatus === 'stopped') {
    summaryLabel = 'Stopped';
  } else if (resolvedStatus === 'interrupted') {
    summaryLabel = 'Interrupted';
  } else if (resolvedStatus === 'failed') {
    summaryLabel = 'Failed';
  } else if (queries.length > 0) {
    summaryLabel = `Searching · ${queries.length} ${queries.length === 1 ? 'query' : 'queries'}`;
  } else if (safeRefs.length > 0) {
    summaryLabel = `Found ${safeRefs.length} ${safeRefs.length === 1 ? 'source' : 'sources'}`;
  } else if (steps.some((s) => s.kind === 'think') && displayDurationMs) {
    summaryLabel = `Thought for ${formatDuration(displayDurationMs)}`;
  } else if (steps.some((s) => s.kind === 'write')) {
    summaryLabel = 'Writing answer';
  } else if (steps.length > 0) {
    summaryLabel = `Completed · ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`;
  } else if (displayDurationMs) {
    summaryLabel = `Thought for ${formatDuration(displayDurationMs)}`;
  }

  const summaryMetaParts: string[] = [];
  if (displayDurationMs && (isActivelyWorking || queries.length > 0 || steps.length > 0)) {
    const durationLabel = formatDuration(displayDurationMs);
    if (!summaryLabel.includes(durationLabel)) {
      summaryMetaParts.push(durationLabel);
    }
  }
  if (safeRefs.length > 0 && !summaryLabel.includes('source')) {
    summaryMetaParts.push(`${safeRefs.length} ${safeRefs.length === 1 ? 'source' : 'sources'}`);
  } else if (
    steps.length > 0 &&
    !summaryLabel.includes('step') &&
    (queries.length > 0 || isActivelyWorking)
  ) {
    summaryMetaParts.push(`${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`);
  }

  const effectiveSteps: ActivityStep[] =
    steps.length > 0
      ? steps
      : [
          {
            id: 'observed-status',
            kind: queries.length > 0 ? 'research' : 'analyze',
            label: summaryLabel,
            queries: queries.length > 0 ? queries : undefined,
            status:
              resolvedStatus === 'streaming'
                ? 'running'
                : resolvedStatus === 'stopped'
                  ? 'stopped'
                  : resolvedStatus === 'interrupted'
                    ? 'interrupted'
                    : resolvedStatus === 'failed'
                      ? 'failed'
                      : 'done',
          },
        ];

  const hasResearchStep = effectiveSteps.some((s) => s.kind === 'research');
  const panelId = `activity-panel-${messageId}`;

  return (
    <div className="mb-3.5 space-y-2.5">
      {hasProcessMeta && (
        <div
          className={`rounded-xl border transition-colors ${
            expanded
              ? 'border-neutral-200/90 bg-neutral-50/75 dark:border-neutral-800 dark:bg-[#1B1B1B]/90'
              : 'border-transparent bg-transparent'
          }`}
        >
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            aria-controls={panelId}
            className={`group/activity flex w-full items-center justify-between gap-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
              expanded
                ? 'px-3.5 py-2.5 text-neutral-800 dark:text-neutral-100'
                : 'inline-flex w-auto rounded-lg py-1 pr-2 text-neutral-600 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-neutral-100'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2 text-xs font-medium" aria-live="polite">
              {isActivelyWorking ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-teal-700 dark:text-teal-400" />
              ) : resolvedStatus === 'stopped' ? (
                <Square className="h-3 w-3 shrink-0 text-amber-700 dark:text-amber-400" />
              ) : resolvedStatus === 'interrupted' ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
              ) : resolvedStatus === 'failed' ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-700/80 group-hover/activity:text-teal-700 dark:text-teal-400/80 dark:group-hover/activity:text-teal-300" />
              )}
              <span className="truncate">{summaryLabel}</span>
              {summaryMetaParts.length > 0 && (
                <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-normal text-neutral-500 tabular-nums dark:text-neutral-400">
                  {summaryMetaParts.map((part) => (
                    <span key={part} className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true">·</span>
                      <span>{part}</span>
                    </span>
                  ))}
                </span>
              )}
            </span>

            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-neutral-500 group-hover/activity:text-neutral-700 dark:text-neutral-400 dark:group-hover/activity:text-neutral-200">
              <span className="hidden sm:inline">{expanded ? 'Hide' : 'Activity'}</span>
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </span>
          </button>

          {expanded && (
            <div
              id={panelId}
              role="region"
              aria-label="Answer activity timeline"
              className="border-t border-neutral-200/70 px-3.5 pt-3 pb-3.5 dark:border-neutral-800/80"
            >
              <ol className="space-y-3">
                {effectiveSteps.map((step, idx) => {
                  const isLastStep = idx === effectiveSteps.length - 1;
                  const stepQueries =
                    step.queries && step.queries.length > 0
                      ? step.queries
                      : step.kind === 'research' && queries.length > 0
                        ? queries
                        : [];

                  const statusLabel =
                    step.status === 'stopped'
                      ? 'Stopped'
                      : step.status === 'interrupted'
                        ? 'Interrupted'
                        : step.status === 'failed'
                          ? 'Failed'
                          : null;

                  return (
                    <li
                      key={step.id}
                      data-step-id={step.id}
                      data-step-status={step.status}
                      className="relative flex items-start gap-2.5"
                    >
                      {!isLastStep && (
                        <span
                          aria-hidden="true"
                          className="absolute top-5 -bottom-3 left-[7.5px] w-px bg-neutral-200 dark:bg-neutral-700/80"
                        />
                      )}
                      <span
                        className={`relative z-10 mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-md ${
                          step.status === 'running'
                            ? 'text-teal-700 dark:text-teal-400'
                            : step.status === 'stopped' || step.status === 'interrupted'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : step.status === 'failed'
                                ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                : 'bg-neutral-200/80 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200'
                        }`}
                      >
                        {step.status === 'running' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : step.status === 'stopped' ? (
                          <Square className="h-2.5 w-2.5 fill-current" />
                        ) : step.status === 'interrupted' ? (
                          <AlertTriangle className="h-2.5 w-2.5" />
                        ) : step.status === 'failed' ? (
                          <AlertCircle className="h-2.5 w-2.5" />
                        ) : (
                          <Check className="h-2.5 w-2.5 stroke-[2.5]" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p
                            className={`text-xs leading-snug ${
                              step.status === 'running'
                                ? 'font-medium text-neutral-900 dark:text-neutral-100'
                                : 'font-medium text-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            {step.label}
                          </p>
                          {statusLabel && (
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                                step.status === 'failed'
                                  ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          )}
                        </div>
                        {step.detail && (
                          <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                            {step.detail}
                          </p>
                        )}
                        {stepQueries.length > 0 && (
                          <ul
                            aria-label="Provider search queries"
                            className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-700 dark:text-neutral-300"
                          >
                            {stepQueries.map((q, qIdx) => (
                              <li
                                key={`${step.id}-q-${qIdx}`}
                                className="inline-flex items-center gap-1 rounded-md border border-neutral-200/80 bg-white px-2 py-0.5 dark:border-neutral-700 dark:bg-[#242424]"
                              >
                                <Search className="h-3 w-3 shrink-0 text-teal-700 dark:text-teal-400" />
                                <span>{q}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>

              {/* Show provider queries when they arrived without an explicit research step */}
              {!hasResearchStep && queries.length > 0 && (
                <div className="mt-3 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800/80">
                  <p className="mb-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    Search queries
                  </p>
                  <ul className="flex flex-wrap gap-1.5 text-[11px] text-neutral-700 dark:text-neutral-300">
                    {queries.map((q, idx) => (
                      <li
                        key={`extra-q-${idx}`}
                        className="inline-flex items-center gap-1 rounded-md border border-neutral-200/80 bg-white px-2 py-0.5 dark:border-neutral-700 dark:bg-[#242424]"
                      >
                        <Search className="h-3 w-3 shrink-0 text-teal-700 dark:text-teal-400" />
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Show returned sources inside expanded timeline */}
              {safeRefs.length > 0 && (
                <div className="mt-3 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800/80">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                      Returned sources ({safeRefs.length})
                    </p>
                    {onOpenSourcesPanel && (
                      <button
                        type="button"
                        onClick={onOpenSourcesPanel}
                        className="text-[11px] font-medium text-teal-700 hover:underline focus-visible:outline-2 focus-visible:outline-teal-700 dark:text-teal-400"
                      >
                        Open Sources panel
                      </button>
                    )}
                  </div>
                  <ol className="space-y-1">
                    {safeRefs.map((ref) => (
                      <li key={`timeline-${ref.id}`}>
                        <button
                          type="button"
                          onClick={() => onSelectSource?.(ref)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs text-neutral-700 transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-teal-700 dark:text-neutral-300 dark:hover:bg-[#242424]"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-neutral-200/80 font-mono text-[10px] font-semibold text-neutral-700 tabular-nums dark:bg-neutral-800 dark:text-neutral-300">
                              {ref.index}
                            </span>
                            <span className="truncate font-medium">{ref.title}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-neutral-500 dark:text-neutral-400">
                            {ref.domain}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Grounded Web References & Compact Search Summary */}
      {showSourcesBlock && (
        <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-3 dark:border-neutral-800 dark:bg-[#1B1B1B]/90">
          {queries.length > 0 && !expanded && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-300">
                <Search className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                <span>Searched</span>
              </span>
              {queries.map((q, i) => (
                <span key={`${q}-${i}`} className="inline-flex items-center gap-2 text-[11px] text-neutral-600 dark:text-neutral-300">
                  {i > 0 && <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>}
                  <span>{q}</span>
                </span>
              ))}
            </div>
          )}

          {safeRefs.length > 0 && (
            <div className={queries.length > 0 && !expanded ? 'mt-2.5 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800/80' : ''}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  <Globe className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>Sources ({safeRefs.length})</span>
                </span>
                {onOpenSourcesPanel && (
                  <button
                    type="button"
                    onClick={onOpenSourcesPanel}
                    className="inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap text-teal-700 hover:text-teal-900 focus-visible:outline-2 focus-visible:outline-teal-700 dark:text-teal-400 dark:hover:text-teal-300"
                  >
                    <span>{sourcesOpen ? 'Viewing sources' : `View all ${safeRefs.length}`}</span>
                    <ChevronRight className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {safeRefs.slice(0, 3).map((ref) => (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() => onSelectSource?.(ref)}
                    className="group/src flex min-w-0 flex-col justify-between rounded-lg border border-neutral-200/90 bg-white px-2.5 py-2 text-left transition-colors hover:border-teal-700/40 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-teal-700 dark:border-neutral-800 dark:bg-[#242424] dark:hover:border-teal-400/40 dark:hover:bg-[#2A2A2A]"
                  >
                    <p className="line-clamp-2 text-xs font-medium leading-snug text-neutral-800 group-hover/src:text-teal-800 dark:text-neutral-200 dark:group-hover/src:text-teal-300">
                      {ref.title}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-neutral-100 font-mono text-[10px] font-semibold text-neutral-600 tabular-nums dark:bg-neutral-800 dark:text-neutral-300">
                          {ref.index}
                        </span>
                        <span className="truncate">{ref.domain}</span>
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover/src:opacity-100" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function useIsDesktopLg(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return isDesktop;
}

interface SourcesPanelProps {
  references: SearchReference[];
  searchQueries?: string[];
  highlightedSourceId: string | null;
  forceDrawer?: boolean;
  onHighlightSource: (id: string) => void;
  onClose: () => void;
}

export function SourcesPanel({
  references,
  searchQueries,
  highlightedSourceId,
  forceDrawer = false,
  onHighlightSource,
  onClose,
}: SourcesPanelProps) {
  const isDesktopLg = useIsDesktopLg();
  const useInlineAside = isDesktopLg && !forceDrawer;
  const itemRefs = useRef<Record<string, HTMLLIElement | null>>({});
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const safeRefs = references.filter((r) => isSafeHttpUrl(r.url));
  const queries = (searchQueries ?? []).filter((q) => q.trim().length > 0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!useInlineAside) {
      closeButtonRef.current?.focus();
    }
  }, [useInlineAside]);

  useEffect(() => {
    if (highlightedSourceId && itemRefs.current[highlightedSourceId]) {
      itemRefs.current[highlightedSourceId]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [highlightedSourceId]);

  const panelBody = (
    <>
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-neutral-200/80 px-4 dark:border-neutral-800">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Sources
          </h2>
          <span className="font-mono text-xs text-neutral-500 tabular-nums dark:text-neutral-400">
            ({safeRefs.length})
          </span>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label="Close sources panel"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {queries.length > 0 && (
          <div className="mb-4">
            <p className="mb-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Search queries
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {queries.map((q, idx) => (
                <li
                  key={`panel-q-${idx}`}
                  className="inline-flex items-center gap-1 rounded-md border border-neutral-200/90 bg-white px-2 py-1 text-[11px] text-neutral-700 dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
                >
                  <Search className="h-3 w-3 shrink-0 text-teal-700 dark:text-teal-400" />
                  <span>{q}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <ol className="space-y-2.5">
          {safeRefs.map((ref) => {
            const isHighlighted = highlightedSourceId === ref.id;
            return (
              <li
                key={ref.id}
                ref={(el) => {
                  itemRefs.current[ref.id] = el;
                }}
                data-source-id={ref.id}
                data-highlighted={isHighlighted ? 'true' : undefined}
                aria-current={isHighlighted ? 'true' : undefined}
                className={`rounded-xl border transition-colors ${
                  isHighlighted
                    ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-700/30 dark:border-teal-400 dark:bg-teal-950/30 dark:ring-teal-400/30'
                    : 'border-neutral-200/90 bg-white dark:border-neutral-800 dark:bg-[#242424]'
                }`}
              >
                <div className="p-3">
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => onHighlightSource(ref.id)}
                      aria-label={`Highlight source ${ref.index}`}
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-teal-700 ${
                        isHighlighted
                          ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-neutral-950'
                          : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200'
                      }`}
                    >
                      {ref.index}
                    </button>
                    <div className="min-w-0 flex-1">
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group/link inline-flex items-start gap-1.5 text-xs font-semibold leading-snug text-neutral-900 hover:text-teal-800 focus-visible:outline-2 focus-visible:outline-teal-700 dark:text-neutral-100 dark:hover:text-teal-300"
                      >
                        <span>{ref.title}</span>
                        <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-neutral-400 group-hover/link:text-teal-700 dark:group-hover/link:text-teal-300" />
                      </a>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                        {ref.domain}
                      </p>
                      {ref.snippet && (
                        <p className="mt-1.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                          {ref.snippet}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </>
  );

  if (useInlineAside) {
    return (
      <aside
        aria-label="Sources"
        className="no-print flex h-full w-[340px] shrink-0 flex-col border-l border-neutral-200/80 bg-[#FAF9F7] xl:w-[380px] dark:border-neutral-800 dark:bg-[#191919]"
      >
        {panelBody}
      </aside>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sources"
      onClick={onClose}
      className="no-print fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-sm flex-col border-l border-neutral-200 bg-[#FAF9F7] shadow-2xl dark:border-neutral-800 dark:bg-[#191919]"
      >
        {panelBody}
      </div>
    </div>
  );
}
