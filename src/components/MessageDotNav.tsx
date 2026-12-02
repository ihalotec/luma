import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, List, X } from 'lucide-react';
import type { ChatMessage } from '../types/chat';
import { extractUserTurns } from '../utils/chatLogic';

interface MessageDotNavProps {
  messages: ChatMessage[];
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onJumpToMessage: (messageId: string) => void;
}

export function MessageDotNav({
  messages,
  scrollContainerRef,
  onJumpToMessage,
}: MessageDotNavProps) {
  const turns = useMemo(() => extractUserTurns(messages), [messages]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);

  const navRef = useRef<HTMLDivElement | null>(null);
  const manualLockUntilRef = useRef<number>(0);

  const computeActiveTurn = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || turns.length === 0) return;
    if (Date.now() < manualLockUntilRef.current) return;

    const containerRect = container.getBoundingClientRect();
    const readingAnchorY = containerRect.top + Math.min(160, containerRect.height * 0.28);

    // If scrolled right to the bottom, activate the final turn
    const remainingBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (remainingBottom < 36) {
      setActiveId(turns[turns.length - 1].id);
      return;
    }

    let chosenId = turns[0].id;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const turn of turns) {
      const el = container.querySelector<HTMLElement>(`[data-message-id="${turn.id}"]`);
      if (!el) continue;
      const top = el.getBoundingClientRect().top;

      // Prefer the last turn that has crossed above the reading anchor
      if (top <= readingAnchorY) {
        chosenId = turn.id;
        bestDistance = Math.abs(readingAnchorY - top);
      } else if (bestDistance === Number.POSITIVE_INFINITY) {
        chosenId = turn.id;
        bestDistance = top - readingAnchorY;
      }
    }

    setActiveId(chosenId);
  }, [scrollContainerRef, turns]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || turns.length < 2) return;

    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeActiveTurn();
      });
    };

    computeActiveTurn();
    container.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [computeActiveTurn, scrollContainerRef, turns.length]);

  // Close outline drawer on outside click or Escape
  useEffect(() => {
    if (!outlineOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOutlineOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOutlineOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [outlineOpen]);

  // Reset active turn when switching conversations
  useEffect(() => {
    if (turns.length > 0 && (!activeId || !turns.some((t) => t.id === activeId))) {
      setActiveId(turns[turns.length - 1].id);
    }
  }, [activeId, turns]);

  if (turns.length < 2) return null;

  const activeIndex = Math.max(
    0,
    turns.findIndex((t) => t.id === activeId)
  );

  const jumpTo = (messageId: string) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`);
    if (target) {
      manualLockUntilRef.current = Date.now() + 550;
      setActiveId(messageId);
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onJumpToMessage(messageId);
    }
  };

  const stepTurn = (delta: -1 | 1) => {
    const nextIdx = Math.min(turns.length - 1, Math.max(0, activeIndex + delta));
    jumpTo(turns[nextIdx].id);
  };

  const padNum = (n: number) => String(n).padStart(2, '0');

  return (
    <div
      ref={navRef}
      aria-label="Conversation message navigator"
      className="no-print pointer-events-none absolute top-1/2 right-2 z-20 -translate-y-1/2 sm:right-3.5"
    >
      <div className="pointer-events-auto relative flex flex-col items-end">
        {/* Expanded Quick-Jump Outline Popover */}
        {outlineOpen && (
          <div
            role="dialog"
            aria-label="Jump to message"
            className="absolute top-1/2 right-9 w-72 -translate-y-1/2 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white/98 shadow-xl backdrop-blur-sm dark:border-neutral-700/90 dark:bg-[#242424]/98"
          >
            <div className="flex items-center justify-between border-b border-neutral-200/75 px-3.5 py-2.5 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                  Messages
                </span>
                <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                  {padNum(activeIndex + 1)} / {padNum(turns.length)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOutlineOpen(false)}
                aria-label="Close message list"
                className="rounded-md p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <ul className="max-h-72 overflow-y-auto p-1.5">
              {turns.map((turn) => {
                const isActive = turn.id === activeId;
                return (
                  <li key={turn.id}>
                    <button
                      type="button"
                      onClick={() => {
                        jumpTo(turn.id);
                        setOutlineOpen(false);
                      }}
                      className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                        isActive
                          ? 'bg-neutral-100 text-neutral-950 dark:bg-neutral-800 dark:text-white'
                          : 'text-neutral-600 hover:bg-neutral-100/70 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white'
                      }`}
                    >
                      <span
                        className={`mt-0.5 shrink-0 font-mono text-[11px] tabular-nums ${
                          isActive
                            ? 'font-semibold text-teal-700 dark:text-teal-400'
                            : 'text-neutral-400 dark:text-neutral-500'
                        }`}
                      >
                        {padNum(turn.turnNumber)}
                      </span>
                      <span className="line-clamp-2 text-xs leading-snug">{turn.preview}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Compact Vertical Dot Rail */}
        <div className="flex flex-col items-end rounded-2xl py-1.5">
          {/* Quick Outline Toggle + Step Up */}
          <div className="mb-1 flex flex-col items-end gap-0.5 pr-1">
            <button
              type="button"
              onClick={() => setOutlineOpen((prev) => !prev)}
              aria-label="Open message jump list"
              aria-expanded={outlineOpen}
              title={`Jump to message (${turns.length} messages)`}
              className={`flex h-6 w-6 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-teal-700 ${
                outlineOpen
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                  : 'text-neutral-400 hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => stepTurn(-1)}
              disabled={activeIndex === 0}
              aria-label="Previous message"
              title="Previous message"
              className="flex h-5 w-6 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-25 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Vertical Dots List */}
          <nav
            aria-label="Jump to user message"
            className="flex max-h-[48vh] flex-col items-end overflow-y-auto py-0.5 pr-1.5"
          >
            {turns.map((turn) => {
              const isActive = turn.id === activeId;
              const isHovered = turn.id === hoveredId;

              return (
                <div key={turn.id} className="relative flex items-center justify-end">
                  {/* Hover / Focus Preview Popover aligned right next to this dot */}
                  {isHovered && !outlineOpen && (
                    <div
                      role="tooltip"
                      className="pointer-events-none absolute top-1/2 right-7 w-60 -translate-y-1/2 rounded-xl border border-neutral-200/90 bg-white px-3 py-2 shadow-lg dark:border-neutral-700 dark:bg-[#262626]"
                    >
                      <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] font-medium text-neutral-400 tabular-nums">
                        <span className="font-mono">
                          {padNum(turn.turnNumber)} / {padNum(turns.length)}
                        </span>
                        {isActive && (
                          <span className="text-teal-700 dark:text-teal-400">Viewing</span>
                        )}
                      </div>
                      <p className="line-clamp-2 text-xs leading-snug text-neutral-800 dark:text-neutral-200">
                        {turn.preview}
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => jumpTo(turn.id)}
                    onMouseEnter={() => setHoveredId(turn.id)}
                    onMouseLeave={() => setHoveredId((prev) => (prev === turn.id ? null : prev))}
                    onFocus={() => setHoveredId(turn.id)}
                    onBlur={() => setHoveredId((prev) => (prev === turn.id ? null : prev))}
                    aria-label={`Message ${turn.turnNumber}: ${turn.preview}`}
                    aria-current={isActive ? 'location' : undefined}
                    className="group flex h-5 w-7 items-center justify-end focus-visible:outline-none"
                  >
                    <span
                      className={`block rounded-full transition-all duration-150 ${
                        isActive
                          ? 'h-[5px] w-4 bg-teal-700 dark:bg-teal-400'
                          : isHovered
                            ? 'h-[5px] w-3 bg-neutral-700 dark:bg-neutral-200'
                            : 'h-[5px] w-[5px] bg-neutral-300 group-hover:w-3 group-hover:bg-neutral-500 dark:bg-neutral-600 dark:group-hover:bg-neutral-400'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </nav>

          {/* Step Down */}
          <div className="mt-1 flex flex-col items-end pr-1">
            <button
              type="button"
              onClick={() => stepTurn(1)}
              disabled={activeIndex === turns.length - 1}
              aria-label="Next message"
              title="Next message"
              className="flex h-5 w-6 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-25 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
