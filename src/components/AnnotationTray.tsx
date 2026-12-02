import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  MessageSquarePlus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { ArtifactComment } from '../types/chat';

export interface PendingAnnotation {
  x?: number;
  y?: number;
  slideIndex?: number;
  targetLabel: string;
  excerpt?: string;
}

interface CanvasAnnotationLayerProps {
  annotating: boolean;
  comments: ArtifactComment[];
  pendingPin: PendingAnnotation | null;
  activeCommentId: string | null;
  onPlacePin: (coords: { x: number; y: number }) => void;
  onSelectComment: (comment: ArtifactComment) => void;
  children: React.ReactNode;
}

export function CanvasAnnotationLayer({
  annotating,
  comments,
  pendingPin,
  activeCommentId,
  onPlacePin,
  onSelectComment,
  children,
}: CanvasAnnotationLayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!annotating || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(96, Math.max(4, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(96, Math.max(4, ((e.clientY - rect.top) / rect.height) * 100));
    onPlacePin({ x: Math.round(x), y: Math.round(y) });
  };

  const pinnedComments = comments.filter(
    (c) => !c.resolved && typeof c.x === 'number' && typeof c.y === 'number'
  );

  return (
    <div ref={containerRef} className="relative">
      {children}

      {/* Interactive click-capture scrim when Annotate mode is active */}
      {annotating && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Click anywhere on canvas to place a comment pin"
          onClick={handleOverlayClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onPlacePin({ x: 50, y: 50 });
            }
          }}
          className="absolute inset-0 z-20 cursor-crosshair rounded-2xl ring-2 ring-teal-600/60 ring-inset dark:ring-teal-400/60"
        >
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-neutral-900/85 px-3 py-1 text-[11px] font-medium whitespace-nowrap text-white shadow-sm backdrop-blur-xs dark:bg-white/90 dark:text-neutral-950">
            Click anywhere to pin a comment
          </div>
        </div>
      )}

      {/* Existing numbered comment pins */}
      {pinnedComments.map((comment, idx) => {
        const isActive = comment.id === activeCommentId;
        return (
          <button
            key={comment.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectComment(comment);
            }}
            aria-label={`Comment ${idx + 1}: ${comment.body}`}
            title={comment.body}
            style={{ left: `${comment.x}%`, top: `${comment.y}%` }}
            className={`absolute z-30 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-mono text-[11px] font-semibold shadow-md transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
              isActive
                ? 'scale-110 bg-neutral-950 text-white ring-2 ring-teal-400 dark:bg-white dark:text-neutral-950'
                : 'bg-teal-700 text-white ring-2 ring-white dark:bg-teal-500 dark:text-neutral-950 dark:ring-[#1C1C1C]'
            }`}
          >
            {idx + 1}
          </button>
        );
      })}

      {/* Pending draft pin preview */}
      {pendingPin && typeof pendingPin.x === 'number' && typeof pendingPin.y === 'number' && (
        <div
          aria-hidden="true"
          style={{ left: `${pendingPin.x}%`, top: `${pendingPin.y}%` }}
          className="pointer-events-none absolute z-30 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-amber-500 font-mono text-[11px] font-bold text-white ring-2 ring-white shadow-md"
        >
          +
        </div>
      )}
    </div>
  );
}

interface AnnotationTrayProps {
  comments: ArtifactComment[];
  pendingAnnotation: PendingAnnotation | null;
  activeCommentId: string | null;
  isBusy: boolean;
  onAddComment: (draft: PendingAnnotation, body: string) => void;
  onCancelPending: () => void;
  onDeleteComment: (commentId: string) => void;
  onClearComments: () => void;
  onSelectComment: (comment: ArtifactComment) => void;
  onSendAllToChat: () => void;
  onInsertIntoComposer: () => void;
}

export function AnnotationTray({
  comments,
  pendingAnnotation,
  activeCommentId,
  isBusy,
  onAddComment,
  onCancelPending,
  onDeleteComment,
  onClearComments,
  onSelectComment,
  onSendAllToChat,
  onInsertIntoComposer,
}: AnnotationTrayProps) {
  const [draftBody, setDraftBody] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openComments = comments.filter((c) => !c.resolved);

  useEffect(() => {
    if (pendingAnnotation) {
      setCollapsed(false);
      setDraftBody('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [pendingAnnotation]);

  if (!pendingAnnotation && openComments.length === 0) {
    return null;
  }

  const handleSubmitDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAnnotation || !draftBody.trim()) return;
    onAddComment(pendingAnnotation, draftBody.trim());
    setDraftBody('');
  };

  return (
    <div
      aria-label="Artifact comments"
      className="shrink-0 border-t border-neutral-200 bg-neutral-50/90 dark:border-neutral-800 dark:bg-[#171717]"
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2 px-4 py-2">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
          <span>
            Review comments
            {openComments.length > 0 && (
              <span className="ml-1 font-mono text-[11px] text-neutral-500 tabular-nums dark:text-neutral-400">
                ({openComments.length})
              </span>
            )}
          </span>
          {collapsed ? <ChevronUp className="h-3.5 w-3.5 text-neutral-400" /> : <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />}
        </button>

        {openComments.length > 0 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClearComments}
              disabled={isBusy}
              className="rounded-md px-2 py-1 text-[11px] font-medium text-neutral-500 hover:bg-neutral-200/60 hover:text-neutral-900 disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={onInsertIntoComposer}
              disabled={isBusy}
              title="Insert comments into chatbox to edit before sending"
              aria-label="Insert comments into chatbox"
              className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <CornerDownLeft className="h-3 w-3" />
              <span className="hidden sm:inline">Draft in chat</span>
            </button>
            <button
              type="button"
              onClick={onSendAllToChat}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-500 dark:text-neutral-950 dark:hover:bg-teal-400"
            >
              <Send className="h-3 w-3" />
              <span>{isBusy ? 'Applying...' : `Send all (${openComments.length})`}</span>
            </button>
          </div>
        )}
      </div>

      {/* Pending comment draft form + Open comments list */}
      {!collapsed && (
        <div className="max-h-52 space-y-2 overflow-y-auto px-4 pb-3">
          {pendingAnnotation && (
            <form
              onSubmit={handleSubmitDraft}
              className="rounded-xl border border-teal-700/40 bg-white p-2.5 shadow-xs dark:border-teal-400/40 dark:bg-[#222222]"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                <span className="truncate font-medium text-teal-700 dark:text-teal-400">
                  {pendingAnnotation.targetLabel}
                  {typeof pendingAnnotation.x === 'number' && typeof pendingAnnotation.y === 'number'
                    ? ` · (${pendingAnnotation.x}%, ${pendingAnnotation.y}%)`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={onCancelPending}
                  aria-label="Cancel comment"
                  className="rounded p-0.5 hover:bg-neutral-100 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {pendingAnnotation.excerpt && (
                <p className="mb-1.5 truncate rounded bg-neutral-100 px-2 py-1 text-[11px] italic text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                  “{pendingAnnotation.excerpt}”
                </p>
              )}
              <div className="flex items-center gap-2">
                <label htmlFor="artifact-comment-input" className="sr-only">
                  Add annotation comment
                </label>
                <input
                  id="artifact-comment-input"
                  ref={inputRef}
                  type="text"
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') onCancelPending();
                  }}
                  placeholder="Write what you'd like changed here..."
                  className="min-w-0 flex-1 bg-transparent text-xs text-neutral-900 placeholder-neutral-400 focus:outline-none dark:text-neutral-100"
                />
                <button
                  type="submit"
                  disabled={!draftBody.trim()}
                  className="rounded-lg bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-40 dark:bg-white dark:text-neutral-950"
                >
                  Add
                </button>
              </div>
            </form>
          )}

          {openComments.length > 0 && (
            <ul className="space-y-1.5">
              {openComments.map((comment, idx) => {
                const isActive = comment.id === activeCommentId;
                return (
                  <li
                    key={comment.id}
                    className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs transition-colors ${
                      isActive
                        ? 'border-teal-700/60 bg-white dark:border-teal-400/60 dark:bg-[#242424]'
                        : 'border-neutral-200/80 bg-white/80 hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#212121]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectComment(comment)}
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700 font-mono text-[10px] font-semibold text-white dark:bg-teal-500 dark:text-neutral-950"
                    >
                      {idx + 1}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectComment(comment)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                        {comment.targetLabel}
                        {typeof comment.x === 'number' && typeof comment.y === 'number'
                          ? ` · (${comment.x}%, ${comment.y}%)`
                          : ''}
                      </p>
                      {comment.excerpt && (
                        <p className="mt-0.5 truncate text-[11px] italic text-neutral-400">
                          “{comment.excerpt}”
                        </p>
                      )}
                      <p className="mt-0.5 leading-snug text-neutral-900 dark:text-neutral-100">
                        {comment.body}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteComment(comment.id)}
                      aria-label={`Remove comment ${idx + 1}`}
                      className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-red-600 dark:hover:bg-neutral-800 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
