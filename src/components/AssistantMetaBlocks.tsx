import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import type { ActivityStep, SearchReference } from '../types/chat';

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
  thinking?: string;
  thinkingDurationMs?: number;
  startedAt?: number;
  activitySteps?: ActivityStep[];
  searchQueries?: string[];
  references?: SearchReference[];
  isStreaming: boolean;
  hasAnswerContent: boolean;
  referencesDrawerOpen?: boolean;
  onToggleReferencesDrawer?: () => void;
}

export function AssistantMetaBlocks({
  thinking,
  thinkingDurationMs,
  startedAt,
  activitySteps,
  searchQueries,
  references,
  isStreaming,
  hasAnswerContent,
  referencesDrawerOpen = false,
  onToggleReferencesDrawer,
}: AssistantMetaBlocksProps) {
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);
  const [localSourcesExpanded, setLocalSourcesExpanded] = useState(false);
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(() =>
    startedAt ? Math.max(0, Date.now() - startedAt) : 0
  );

  const safeRefs = (references ?? []).filter((r) => isSafeHttpUrl(r.url));
  const queries = (searchQueries ?? []).filter((q) => q.trim().length > 0);
  const steps = activitySteps ?? [];
  const hasThinkingText = Boolean(thinking && thinking.trim().length > 0);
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

  // Auto-open while actively thinking/researching, auto-collapse once complete unless user toggled manually
  const isExpanded = manualExpanded !== null ? manualExpanded : isActivelyWorking;

  const showActivityBlock = steps.length > 0 || hasThinkingText || isActivelyWorking;
  const showSearchedRow = queries.length > 0 && !isExpanded;
  const showSourcesBlock = safeRefs.length > 0 || showSearchedRow;

  const isDrawerOpen = referencesDrawerOpen || localSourcesExpanded;
  const toggleDrawer = () => {
    if (onToggleReferencesDrawer) {
      onToggleReferencesDrawer();
    } else {
      setLocalSourcesExpanded((prev) => !prev);
    }
  };

  if (!showActivityBlock && !showSourcesBlock) {
    return null;
  }

  const runningStep = [...steps].reverse().find((s) => s.status === 'running');
  const displayDurationMs = isActivelyWorking
    ? liveElapsedMs
    : (thinkingDurationMs ?? (startedAt && liveElapsedMs > 0 ? liveElapsedMs : undefined));

  const summaryLabel = isActivelyWorking
    ? runningStep?.label || (queries.length > 0 ? 'Researching sources' : 'Thinking & researching')
    : queries.length > 0
      ? `Researched ${queries.length} ${queries.length === 1 ? 'query' : 'queries'}`
      : hasThinkingText
        ? `Thought for ${formatDuration(displayDurationMs)}`
        : steps.length > 0
          ? `Completed ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`
          : 'Reasoning complete';

  const summaryMetaParts: string[] = [];
  if (isActivelyWorking) {
    summaryMetaParts.push(formatDuration(displayDurationMs));
  } else if (displayDurationMs && queries.length > 0) {
    summaryMetaParts.push(formatDuration(displayDurationMs));
  } else if (displayDurationMs && !hasThinkingText && steps.length > 0) {
    summaryMetaParts.push(formatDuration(displayDurationMs));
  }
  if (safeRefs.length > 0) {
    summaryMetaParts.push(`${safeRefs.length} ${safeRefs.length === 1 ? 'source' : 'sources'}`);
  } else if (steps.length > 0 && (hasThinkingText || queries.length > 0)) {
    summaryMetaParts.push(`${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`);
  }

  const effectiveSteps: ActivityStep[] =
    steps.length > 0
      ? steps
      : [
          {
            id: 'fallback-think',
            kind: queries.length > 0 ? 'research' : 'think',
            label: isActivelyWorking ? 'Thinking & analyzing context' : 'Completed analysis',
            queries: queries.length > 0 ? queries : undefined,
            status: isActivelyWorking ? 'running' : 'done',
          },
        ];

  return (
    <div className="mb-3.5 space-y-2.5">
      {/* Perplexity-Style Expandable Live Thinking & Researching Panel */}
      {showActivityBlock && (
        <div
          className={`rounded-xl border transition-colors ${
            isExpanded
              ? 'border-neutral-200/90 bg-neutral-50/75 dark:border-neutral-800 dark:bg-[#1B1B1B]/90'
              : 'border-transparent bg-transparent'
          }`}
        >
          <button
            type="button"
            onClick={() => setManualExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            className={`group/activity flex w-full items-center justify-between gap-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
              isExpanded
                ? 'px-3.5 py-2.5 text-neutral-800 dark:text-neutral-100'
                : 'inline-flex w-auto rounded-lg py-1 pr-2 text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2 text-xs font-medium">
              {isActivelyWorking ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-teal-700 dark:text-teal-400" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-700/80 group-hover/activity:text-teal-700 dark:text-teal-400/80 dark:group-hover/activity:text-teal-300" />
              )}
              <span className="truncate">{summaryLabel}</span>
              {summaryMetaParts.length > 0 && (
                <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-normal text-neutral-400 tabular-nums dark:text-neutral-500">
                  {summaryMetaParts.map((part) => (
                    <span key={part} className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true">·</span>
                      <span>{part}</span>
                    </span>
                  ))}
                </span>
              )}
            </span>

            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-neutral-400 group-hover/activity:text-neutral-600 dark:text-neutral-500 dark:group-hover/activity:text-neutral-300">
              <span className="hidden sm:inline">{isExpanded ? 'Hide' : 'Details'}</span>
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </span>
          </button>

          {isExpanded && (
            <div className="border-t border-neutral-200/70 px-3.5 pt-3 pb-3.5 dark:border-neutral-800/80">
              {/* Vertical Perplexity-style step timeline */}
              <ol className="space-y-3">
                {effectiveSteps.map((step, idx) => {
                  const isLastStep = idx === effectiveSteps.length - 1;
                  const stepQueries =
                    step.queries && step.queries.length > 0
                      ? step.queries
                      : step.kind === 'research' && queries.length > 0
                        ? queries
                        : [];

                  return (
                    <li key={step.id} className="relative flex items-start gap-2.5">
                      {!isLastStep && (
                        <span
                          aria-hidden="true"
                          className="absolute top-5 -bottom-3 left-[7.5px] w-px bg-neutral-200 dark:bg-neutral-700/80"
                        />
                      )}
                      <span
                        className={`relative z-10 mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                          step.status === 'running'
                            ? 'text-teal-700 dark:text-teal-400'
                            : 'bg-neutral-200/80 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'
                        }`}
                      >
                        {step.status === 'running' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-2.5 w-2.5 stroke-[2.5]" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs leading-snug ${
                            step.status === 'running'
                              ? 'font-medium text-neutral-900 dark:text-neutral-100'
                              : 'font-medium text-neutral-700 dark:text-neutral-300'
                          }`}
                        >
                          {step.label}
                        </p>
                        {step.detail && (
                          <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                            {step.detail}
                          </p>
                        )}
                        {stepQueries.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-600 dark:text-neutral-300">
                            {stepQueries.map((q, qIdx) => (
                              <span
                                key={`${step.id}-q-${qIdx}`}
                                className="inline-flex items-center gap-1"
                              >
                                <Search className="h-3 w-3 shrink-0 text-teal-700 dark:text-teal-400" />
                                <span>{q}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>

              {/* Streamed model reasoning notes when available */}
              {hasThinkingText && (
                <div className="mt-3 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800/80">
                  <p className="mb-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    Reasoning notes
                  </p>
                  <div className="max-h-56 overflow-y-auto pr-1 text-[12.5px] leading-relaxed whitespace-pre-wrap text-neutral-600 dark:text-neutral-400">
                    {thinking?.trim()}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Grounded Web References & Compact Search Summary */}
      {showSourcesBlock && (
        <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-3 dark:border-neutral-800 dark:bg-[#1B1B1B]/90">
          {showSearchedRow && (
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
            <div className={showSearchedRow ? 'mt-2.5 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800/80' : ''}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  <Globe className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>Sources ({safeRefs.length})</span>
                </span>
                {safeRefs.length > 3 && (
                  <button
                    type="button"
                    onClick={toggleDrawer}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-900 dark:text-teal-400 dark:hover:text-teal-300"
                  >
                    <span>{isDrawerOpen ? 'Show compact' : `View all ${safeRefs.length}`}</span>
                    {isDrawerOpen ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                  </button>
                )}
              </div>

              {!isDrawerOpen ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {safeRefs.slice(0, 3).map((ref) => (
                    <a
                      key={ref.id}
                      href={ref.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group/src flex min-w-0 flex-col justify-between rounded-lg border border-neutral-200/90 bg-white px-2.5 py-2 transition-colors hover:border-teal-700/40 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-[#242424] dark:hover:border-teal-400/40 dark:hover:bg-[#2A2A2A]"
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
                    </a>
                  ))}
                </div>
              ) : (
                <ol className="space-y-1.5">
                  {safeRefs.map((ref) => (
                    <li key={ref.id}>
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group/item flex items-start gap-2.5 rounded-lg border border-neutral-200/80 bg-white px-3 py-2 transition-colors hover:border-teal-700/40 dark:border-neutral-800 dark:bg-[#242424] dark:hover:border-teal-400/40"
                      >
                        <span className="mt-0.5 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded bg-neutral-100 font-mono text-[10px] font-semibold text-neutral-600 tabular-nums dark:bg-neutral-800 dark:text-neutral-300">
                          {ref.index}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-neutral-900 group-hover/item:text-teal-800 dark:text-neutral-100 dark:group-hover/item:text-teal-300">
                              {ref.title}
                            </span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-neutral-400" />
                          </div>
                          <p className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                            {ref.domain}
                          </p>
                          {ref.snippet && (
                            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-400">
                              {ref.snippet}
                            </p>
                          )}
                        </div>
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

