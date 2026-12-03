import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import type { SearchReference } from '../types/chat';

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim().toLowerCase();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
}

function formatDuration(ms?: number): string {
  if (!ms || ms < 500) return 'a moment';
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
  searchQueries,
  references,
  isStreaming,
  hasAnswerContent,
  referencesDrawerOpen = false,
  onToggleReferencesDrawer,
}: AssistantMetaBlocksProps) {
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  const [localSourcesExpanded, setLocalSourcesExpanded] = useState(false);

  const safeRefs = (references ?? []).filter((r) => isSafeHttpUrl(r.url));
  const queries = (searchQueries ?? []).filter((q) => q.trim().length > 0);
  const isActivelyThinking = isStreaming && !hasAnswerContent && Boolean(thinking);
  const showThinkingBlock = Boolean(thinking && thinking.trim().length > 0);
  const showSearchBlock = queries.length > 0 || safeRefs.length > 0;

  const isDrawerOpen = referencesDrawerOpen || localSourcesExpanded;
  const toggleDrawer = () => {
    if (onToggleReferencesDrawer) {
      onToggleReferencesDrawer();
    } else {
      setLocalSourcesExpanded((prev) => !prev);
    }
  };

  if (!showThinkingBlock && !showSearchBlock) {
    return null;
  }

  return (
    <div className="mb-3.5 space-y-2.5">
      {/* Expandable Thinking Disclosure (quiet ChatGPT / Perplexity style) */}
      {showThinkingBlock && (
        <div>
          <button
            type="button"
            onClick={() => setThinkingExpanded((prev) => !prev)}
            aria-expanded={thinkingExpanded}
            className="group/think inline-flex items-center gap-1.5 rounded-lg py-1 pr-2 text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:text-neutral-100"
          >
            {isActivelyThinking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700 dark:text-teal-400" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-neutral-400 group-hover/think:text-teal-700 dark:text-neutral-500 dark:group-hover/think:text-teal-400" />
            )}
            <span>
              {isActivelyThinking
                ? 'Thinking...'
                : `Thought for ${formatDuration(thinkingDurationMs)}`}
            </span>
            {thinkingExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
            )}
          </button>

          {thinkingExpanded && (
            <div className="mt-1.5 rounded-xl border border-neutral-200/80 bg-neutral-50/80 px-3.5 py-2.5 text-[13px] leading-relaxed text-neutral-600 dark:border-neutral-800 dark:bg-[#1B1B1B] dark:text-neutral-400">
              <div className="max-h-60 overflow-y-auto whitespace-pre-wrap pr-1">
                {thinking?.trim()}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Perplexity-Style Searching Queries & Grounded Web References */}
      {showSearchBlock && (
        <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-3 dark:border-neutral-800 dark:bg-[#1B1B1B]/90">
          {/* Searching queries row */}
          {queries.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-neutral-500 dark:text-neutral-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-300">
                <Search className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                <span>Searched</span>
              </span>
              {queries.map((q, i) => (
                <span
                  key={`${q}-${i}`}
                  className="inline-flex items-center rounded-md border border-neutral-200/90 bg-white px-2 py-0.5 text-[11px] text-neutral-600 dark:border-neutral-700/80 dark:bg-[#242424] dark:text-neutral-300"
                >
                  {q}
                </span>
              ))}
            </div>
          )}

          {/* Compact Source Cards Row (Perplexity style) */}
          {safeRefs.length > 0 && (
            <div className={queries.length > 0 ? 'mt-2.5 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800/80' : ''}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
                  <Globe className="h-3 w-3" />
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
