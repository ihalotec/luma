import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileDown,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Monitor,
  Plus,
  Printer,
  RefreshCw,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ArtifactComment,
  DocumentArtifact,
  HtmlArtifact,
  SlideDeckArtifact,
  SlideItem,
  SlideLayout,
  SlideThemeId,
  StudioArtifact,
  VisualArtifact,
} from '../types/chat';
import { computeDocumentStats, createBlankSlide, reorderSlides } from '../utils/chatLogic';
import {
  exportDocumentToDocx,
  exportDocumentToMarkdown,
  exportHtmlArtifact,
  exportSlideDeckToPptx,
  exportVisualToPng,
  exportVisualToSvg,
  SLIDE_THEMES,
} from '../utils/exporters';
import { sanitizeSvgMarkup, svgToDataUrl } from '../utils/svgSanitizer';
import { MarkdownRenderer } from './MarkdownRenderer';
import {
  AnnotationTray,
  CanvasAnnotationLayer,
  type PendingAnnotation,
} from './AnnotationTray';

interface StudioPanelProps {
  artifact: StudioArtifact;
  widthPercent?: number;
  onUpdateArtifact: (updated: StudioArtifact) => void;
  onClose: () => void;
  onRefineDocument?: (doc: DocumentArtifact, instruction: string) => Promise<void>;
  onIterateVisual?: (visual: VisualArtifact, nextPrompt: string, nextStyle?: string) => Promise<void>;
  onSendCommentsToChat: (artifact: StudioArtifact, comments: ArtifactComment[]) => Promise<void>;
  onInsertCommentsToComposer: (artifact: StudioArtifact, comments: ArtifactComment[]) => void;
  onNotify?: (message: string) => void;
  isRefining?: boolean;
}

export function StudioPanel({
  artifact,
  widthPercent,
  onUpdateArtifact,
  onClose,
  onRefineDocument,
  onIterateVisual,
  onSendCommentsToChat,
  onInsertCommentsToComposer,
  onNotify,
  isRefining = false,
}: StudioPanelProps) {
  const [annotating, setAnnotating] = useState(false);
  const [pendingAnnotation, setPendingAnnotation] = useState<PendingAnnotation | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [slideJumpIndex, setSlideJumpIndex] = useState<number | null>(null);

  // Reset transient annotation draft when switching to a different artifact
  useEffect(() => {
    setAnnotating(false);
    setPendingAnnotation(null);
    setActiveCommentId(null);
    setSlideJumpIndex(null);
  }, [artifact.id]);

  const comments = artifact.comments ?? [];

  const handleAddComment = (draft: PendingAnnotation, body: string) => {
    const nextComment: ArtifactComment = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: draft.x,
      y: draft.y,
      slideIndex: draft.slideIndex,
      targetLabel: draft.targetLabel,
      excerpt: draft.excerpt,
      body,
      createdAt: Date.now(),
      resolved: false,
    };
    onUpdateArtifact({
      ...artifact,
      comments: [...comments, nextComment],
      updatedAt: Date.now(),
    });
    setPendingAnnotation(null);
    setActiveCommentId(nextComment.id);
    onNotify?.('Comment added');
  };

  const handleDeleteComment = (commentId: string) => {
    onUpdateArtifact({
      ...artifact,
      comments: comments.filter((c) => c.id !== commentId),
      updatedAt: Date.now(),
    });
    if (activeCommentId === commentId) setActiveCommentId(null);
  };

  const handleClearComments = () => {
    onUpdateArtifact({
      ...artifact,
      comments: comments.filter((c) => c.resolved),
      updatedAt: Date.now(),
    });
    setPendingAnnotation(null);
    setActiveCommentId(null);
  };

  const handleSelectComment = (comment: ArtifactComment) => {
    setActiveCommentId(comment.id);
    if (artifact.type === 'slides' && typeof comment.slideIndex === 'number') {
      setSlideJumpIndex(comment.slideIndex);
    }
  };

  const openComments = comments.filter((c) => !c.resolved);

  const handleSendAll = async () => {
    if (openComments.length === 0) return;
    setAnnotating(false);
    setPendingAnnotation(null);
    await onSendCommentsToChat(artifact, openComments);
  };

  const handleInsertDraft = () => {
    if (openComments.length === 0) return;
    setAnnotating(false);
    setPendingAnnotation(null);
    onInsertCommentsToComposer(artifact, openComments);
  };

  return (
    <section
      aria-label={
        artifact.type === 'document'
          ? 'Document Studio'
          : artifact.type === 'slides'
            ? 'PPT Studio'
            : artifact.type === 'html'
              ? 'HTML Studio'
              : 'Image Studio'
      }
      style={widthPercent ? { ['--studio-w' as string]: `${widthPercent}%` } : undefined}
      className="fixed inset-0 z-30 flex h-full w-full flex-col border-l border-neutral-200/80 bg-white lg:static lg:z-auto lg:h-full lg:w-[var(--studio-w,52%)] lg:shrink-0 lg:border-l-0 dark:border-neutral-800 dark:bg-[#1C1C1C]"
    >
      {artifact.type === 'document' && (
        <DocumentStudioView
          doc={artifact}
          annotating={annotating}
          onToggleAnnotate={() => {
            setAnnotating((prev) => {
              const next = !prev;
              if (next) {
                setPendingAnnotation({ targetLabel: `Document · ${artifact.title}` });
              } else {
                setPendingAnnotation(null);
              }
              return next;
            });
          }}
          onRequestComment={(draft) => {
            setPendingAnnotation(draft);
          }}
          onChange={onUpdateArtifact}
          onClose={onClose}
          onRefine={onRefineDocument}
          onNotify={onNotify}
          isRefining={isRefining}
        />
      )}
      {artifact.type === 'slides' && (
        <SlideDeckStudioView
          deck={artifact}
          annotating={annotating}
          comments={comments}
          pendingPin={pendingAnnotation}
          activeCommentId={activeCommentId}
          jumpToSlideIndex={slideJumpIndex}
          onClearJump={() => setSlideJumpIndex(null)}
          onToggleAnnotate={() => {
            setAnnotating((prev) => !prev);
            setPendingAnnotation(null);
          }}
          onPlacePin={(slideIdx, slideTitle, coords) =>
            setPendingAnnotation({
              x: coords.x,
              y: coords.y,
              slideIndex: slideIdx,
              targetLabel: `Slide ${slideIdx + 1} · ${slideTitle}`,
            })
          }
          onSelectComment={handleSelectComment}
          onChange={onUpdateArtifact}
          onClose={onClose}
          onNotify={onNotify}
        />
      )}
      {artifact.type === 'visual' && (
        <VisualStudioView
          visual={artifact}
          annotating={annotating}
          comments={comments}
          pendingPin={pendingAnnotation}
          activeCommentId={activeCommentId}
          onToggleAnnotate={() => {
            setAnnotating((prev) => !prev);
            setPendingAnnotation(null);
          }}
          onPlacePin={(coords) =>
            setPendingAnnotation({
              x: coords.x,
              y: coords.y,
              targetLabel: `Image pin #${openComments.length + 1}`,
            })
          }
          onSelectComment={handleSelectComment}
          onClose={onClose}
          onIterate={onIterateVisual}
          onNotify={onNotify}
          isRefining={isRefining}
        />
      )}
      {artifact.type === 'html' && (
        <HtmlStudioView
          htmlArt={artifact}
          annotating={annotating}
          comments={comments}
          pendingPin={pendingAnnotation}
          activeCommentId={activeCommentId}
          onToggleAnnotate={() => {
            setAnnotating((prev) => !prev);
            setPendingAnnotation(null);
          }}
          onPlacePin={(coords) =>
            setPendingAnnotation({
              x: coords.x,
              y: coords.y,
              targetLabel: `HTML pin #${openComments.length + 1}`,
            })
          }
          onRequestComment={(draft) => setPendingAnnotation(draft)}
          onSelectComment={handleSelectComment}
          onChange={onUpdateArtifact}
          onClose={onClose}
          onNotify={onNotify}
        />
      )}

      {/* Docked Annotation Comments Tray with "Send all to chat" */}
      <AnnotationTray
        comments={comments}
        pendingAnnotation={pendingAnnotation}
        activeCommentId={activeCommentId}
        isBusy={isRefining}
        onAddComment={handleAddComment}
        onCancelPending={() => setPendingAnnotation(null)}
        onDeleteComment={handleDeleteComment}
        onClearComments={handleClearComments}
        onSelectComment={handleSelectComment}
        onSendAllToChat={() => void handleSendAll()}
        onInsertIntoComposer={handleInsertDraft}
      />
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 DOC STUDIO                                 */
/* -------------------------------------------------------------------------- */

function DocumentStudioView({
  doc,
  annotating,
  onToggleAnnotate,
  onRequestComment,
  onChange,
  onClose,
  onRefine,
  onNotify,
  isRefining,
}: {
  doc: DocumentArtifact;
  annotating: boolean;
  onToggleAnnotate: () => void;
  onRequestComment: (draft: PendingAnnotation) => void;
  onChange: (next: DocumentArtifact) => void;
  onClose: () => void;
  onRefine?: (doc: DocumentArtifact, instruction: string) => Promise<void>;
  onNotify?: (message: string) => void;
  isRefining: boolean;
}) {
  const [mode, setMode] = useState<'preview' | 'edit'>('preview');
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [selectedExcerpt, setSelectedExcerpt] = useState<string>('');

  const stats = computeDocumentStats(doc.content);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`# ${doc.title}\n\n${doc.content}`);
      setCopied(true);
      onNotify?.('Document copied');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusError('Could not access clipboard.');
    }
  };

  const handleExportDocx = async () => {
    setExporting(true);
    setStatusError(null);
    try {
      await exportDocumentToDocx(doc);
      onNotify?.('Downloaded .docx');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handlePreviewMouseUp = () => {
    const sel = window.getSelection()?.toString().trim() ?? '';
    if (sel.length >= 3) {
      setSelectedExcerpt(sel.slice(0, 140));
    } else {
      setSelectedExcerpt('');
    }
  };

  return (
    <>
      {/* Studio Top Bar — custom artifact actions & close always pinned top-right */}
      <div className="flex h-14 shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-neutral-200/70 px-4 dark:border-neutral-800/80">
        <div className="flex shrink-0 items-center gap-1 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
          <button
            type="button"
            onClick={() => setMode('preview')}
            aria-pressed={mode === 'preview'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'preview'
                ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2A2A2A] dark:text-white'
                : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('edit')}
            aria-pressed={mode === 'edit'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'edit'
                ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2A2A2A] dark:text-white'
                : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Edit</span>
          </button>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleAnnotate}
            aria-pressed={annotating}
            aria-label="Add comment to document"
            title="Comment"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              annotating
                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/50 dark:text-teal-300'
                : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'
            }`}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Comment</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy document markdown"
            title="Copy"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={() => exportDocumentToMarkdown(doc)}
            aria-label="Download Markdown file"
            title="Download .md"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>.md</span>
          </button>
          <button
            type="button"
            onClick={handleExportDocx}
            disabled={exporting}
            aria-label="Download Word document"
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white hover:bg-neutral-700 disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Exporting...' : '.docx'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Print or save PDF"
            title="Print / Save PDF"
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 xl:inline-flex dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <Printer className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Document Studio"
            title="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick AI Refinement Strip + Highlighted Text Quick Comment */}
      {onRefine && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200/70 bg-neutral-50/70 px-4 py-2 text-xs dark:border-neutral-800 dark:bg-[#171717]">
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedExcerpt ? (
              <button
                type="button"
                onClick={() => {
                  onRequestComment({
                    targetLabel: 'Selected text',
                    excerpt: selectedExcerpt,
                  });
                  setSelectedExcerpt('');
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-neutral-950"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span>Comment on selection</span>
              </button>
            ) : (
              <>
                <span className="text-neutral-500 dark:text-neutral-400">Refine:</span>
                {[
                  { label: 'Shorter', instruction: 'Make this document more concise while preserving all key facts and structure.' },
                  { label: 'Executive tone', instruction: 'Rewrite in a crisp, formal executive tone.' },
                  { label: 'Add action table', instruction: 'Add a clear Next Steps & Owners Markdown table at the end.' },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={isRefining}
                    onClick={() => void onRefine(doc, item.instruction)}
                    className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:text-neutral-950 disabled:opacity-50 dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200 dark:hover:border-neutral-600"
                  >
                    {item.label}
                  </button>
                ))}
              </>
            )}
          </div>
          <span className="font-mono text-[11px] text-neutral-500 tabular-nums dark:text-neutral-400">
            {isRefining ? 'Refining document...' : `${stats.words} words · ${stats.readingMinutes} min read`}
          </span>
        </div>
      )}

      {statusError && (
        <div role="alert" className="mx-4 mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {statusError}
        </div>
      )}

      {/* Document Canvas Body */}
      <div className="flex-1 overflow-y-auto px-6 py-7 sm:px-10" onMouseUp={handlePreviewMouseUp}>
        <div className="mx-auto max-w-2xl">
          {mode === 'preview' ? (
            <>
              <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                {doc.category} · Highlight any text to comment
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl dark:text-neutral-100">
                {doc.title}
              </h1>
              {doc.subtitle && (
                <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">{doc.subtitle}</p>
              )}
              <hr className="my-6 border-neutral-200 dark:border-neutral-800" />
              <MarkdownRenderer content={doc.content} />
            </>
          ) : (
            <div className="space-y-4">
              <div>
                <label htmlFor="doc-title-input" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Document title
                </label>
                <input
                  id="doc-title-input"
                  type="text"
                  value={doc.title}
                  onChange={(e) => onChange({ ...doc, title: e.target.value, updatedAt: Date.now() })}
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3.5 py-2 text-lg font-semibold text-neutral-900 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-100"
                />
              </div>
              <div>
                <label htmlFor="doc-subtitle-input" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Subtitle
                </label>
                <input
                  id="doc-subtitle-input"
                  type="text"
                  value={doc.subtitle}
                  onChange={(e) => onChange({ ...doc, subtitle: e.target.value, updatedAt: Date.now() })}
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3.5 py-2 text-sm text-neutral-700 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
                />
              </div>
              <div>
                <label htmlFor="doc-body-input" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Markdown content
                </label>
                <textarea
                  id="doc-body-input"
                  rows={18}
                  value={doc.content}
                  onChange={(e) => onChange({ ...doc, content: e.target.value, updatedAt: Date.now() })}
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white p-3.5 font-mono text-sm leading-relaxed text-neutral-800 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 PPT STUDIO                                 */
/* -------------------------------------------------------------------------- */

function SlideDeckStudioView({
  deck,
  annotating,
  comments,
  pendingPin,
  activeCommentId,
  jumpToSlideIndex,
  onClearJump,
  onToggleAnnotate,
  onPlacePin,
  onSelectComment,
  onChange,
  onClose,
  onNotify,
}: {
  deck: SlideDeckArtifact;
  annotating: boolean;
  comments: ArtifactComment[];
  pendingPin: PendingAnnotation | null;
  activeCommentId: string | null;
  jumpToSlideIndex: number | null;
  onClearJump: () => void;
  onToggleAnnotate: () => void;
  onPlacePin: (slideIndex: number, slideTitle: string, coords: { x: number; y: number }) => void;
  onSelectComment: (comment: ArtifactComment) => void;
  onChange: (next: SlideDeckArtifact) => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isEditingSlide, setIsEditingSlide] = useState(false);
  const [isPresenting, setIsPresenting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    if (jumpToSlideIndex !== null && jumpToSlideIndex >= 0 && jumpToSlideIndex < deck.slides.length) {
      setActiveIndex(jumpToSlideIndex);
      onClearJump();
    }
  }, [jumpToSlideIndex, deck.slides.length, onClearJump]);

  const safeIndex = Math.min(activeIndex, Math.max(0, deck.slides.length - 1));
  const currentSlide = deck.slides[safeIndex];
  const palette = SLIDE_THEMES[deck.theme] ?? SLIDE_THEMES.editorial;
  const slideComments = comments.filter((c) => c.slideIndex === safeIndex);
  const slidePendingPin = pendingPin?.slideIndex === safeIndex ? pendingPin : null;

  useEffect(() => {
    if (!isPresenting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(deck.slides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Escape') {
        setIsPresenting(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPresenting, deck.slides.length]);

  const updateCurrentSlide = (patch: Partial<SlideItem>) => {
    const nextSlides = deck.slides.map((s, idx) => (idx === safeIndex ? { ...s, ...patch } : s));
    onChange({ ...deck, slides: nextSlides, updatedAt: Date.now() });
  };

  const handleAddSlide = () => {
    const nextSlides = [...deck.slides, createBlankSlide(deck.slides.length)];
    onChange({ ...deck, slides: nextSlides, updatedAt: Date.now() });
    setActiveIndex(nextSlides.length - 1);
    onNotify?.('Slide added');
  };

  const handleDeleteSlide = () => {
    if (deck.slides.length <= 1) return;
    const nextSlides = deck.slides.filter((_, idx) => idx !== safeIndex);
    onChange({ ...deck, slides: nextSlides, updatedAt: Date.now() });
    setActiveIndex(Math.max(0, safeIndex - 1));
    onNotify?.('Slide deleted');
  };

  const handleMoveSlide = (direction: -1 | 1) => {
    const target = safeIndex + direction;
    if (target < 0 || target >= deck.slides.length) return;
    onChange({ ...deck, slides: reorderSlides(deck.slides, safeIndex, target), updatedAt: Date.now() });
    setActiveIndex(target);
  };

  const handleDownloadPptx = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await exportSlideDeckToPptx(deck);
      onNotify?.('Downloaded .pptx');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'PowerPoint export failed.');
    } finally {
      setExporting(false);
    }
  };

  if (!currentSlide) return null;

  return (
    <>
      {/* Slides Header — custom artifact actions & close always pinned top-right */}
      <div className="flex h-14 shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-neutral-200/70 px-4 dark:border-neutral-800/80">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {deck.title}
          </h2>
          <p className="truncate font-mono text-[11px] text-neutral-500 tabular-nums dark:text-neutral-400">
            Slide {safeIndex + 1} of {deck.slides.length} · 16:9
          </p>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleAnnotate}
            aria-pressed={annotating}
            aria-label="Annotate slide with comments"
            title="Annotate"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              annotating
                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/50 dark:text-teal-300'
                : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'
            }`}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{annotating ? 'Annotating' : 'Annotate'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsEditingSlide((prev) => !prev)}
            aria-pressed={isEditingSlide}
            title="Edit slide"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              isEditingSlide
                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/50 dark:text-teal-300'
                : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{isEditingSlide ? 'Done' : 'Edit'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPresenting(true)}
            aria-label="Present slide deck fullscreen"
            title="Present"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Present</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPptx}
            disabled={exporting}
            aria-label="Download PowerPoint presentation"
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white hover:bg-neutral-700 disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Building...' : '.pptx'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Slides Studio"
            title="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Theme & Slide Arrangement Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200/70 bg-neutral-50/70 px-4 py-2 text-xs dark:border-neutral-800 dark:bg-[#171717]">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Slide theme">
          {(Object.keys(SLIDE_THEMES) as SlideThemeId[]).map((themeId) => {
            const t = SLIDE_THEMES[themeId];
            const active = deck.theme === themeId;
            return (
              <button
                key={themeId}
                type="button"
                onClick={() => onChange({ ...deck, theme: themeId, updatedAt: Date.now() })}
                aria-pressed={active}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                    : 'text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white'
                }`}
              >
                {t.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleAddSlide}
            aria-label="Add new slide"
            className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
          <button
            type="button"
            onClick={() => handleMoveSlide(-1)}
            disabled={safeIndex === 0}
            aria-label="Move slide left"
            className="rounded-md p-1 text-neutral-500 hover:bg-neutral-200/70 disabled:opacity-35 dark:hover:bg-neutral-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleMoveSlide(1)}
            disabled={safeIndex === deck.slides.length - 1}
            aria-label="Move slide right"
            className="rounded-md p-1 text-neutral-500 hover:bg-neutral-200/70 disabled:opacity-35 dark:hover:bg-neutral-800"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDeleteSlide}
            disabled={deck.slides.length <= 1}
            aria-label="Delete current slide"
            className="rounded-md p-1 text-neutral-500 hover:bg-red-100 hover:text-red-700 disabled:opacity-35 dark:hover:bg-red-950/60 dark:hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {exportError && (
        <div role="alert" className="mx-4 mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {exportError}
        </div>
      )}

      {/* Main Slide Canvas + Annotation Layer + Editor */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-2xl space-y-4">
          <CanvasAnnotationLayer
            annotating={annotating}
            comments={slideComments}
            pendingPin={slidePendingPin}
            activeCommentId={activeCommentId}
            onPlacePin={(coords) => onPlacePin(safeIndex, currentSlide.title, coords)}
            onSelectComment={onSelectComment}
          >
            <SlideCanvas
              slide={currentSlide}
              deckTitle={deck.title}
              index={safeIndex}
              total={deck.slides.length}
              palette={palette}
            />
          </CanvasAnnotationLayer>

          {/* Prev / Next Navigation */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              disabled={safeIndex === 0}
              aria-label="Previous slide"
              className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous</span>
            </button>
            <span className="font-mono text-xs text-neutral-500 tabular-nums dark:text-neutral-400">
              {safeIndex + 1} / {deck.slides.length}
            </span>
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.min(deck.slides.length - 1, i + 1))}
              disabled={safeIndex === deck.slides.length - 1}
              aria-label="Next slide"
              className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Inline Slide Editor */}
          {isEditingSlide ? (
            <div className="space-y-3 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-[#171717]">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="slide-title-edit" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    Slide heading
                  </label>
                  <input
                    id="slide-title-edit"
                    type="text"
                    value={currentSlide.title}
                    onChange={(e) => updateCurrentSlide({ title: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-sm font-medium text-neutral-900 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-100"
                  />
                </div>
                <div>
                  <label htmlFor="slide-layout-edit" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    Layout
                  </label>
                  <select
                    id="slide-layout-edit"
                    value={currentSlide.layout}
                    onChange={(e) => {
                      const nextLayout = e.target.value as SlideLayout;
                      updateCurrentSlide({
                        layout: nextLayout,
                        bullets:
                          currentSlide.bullets ??
                          (nextLayout === 'bullets' || nextLayout === 'two-column' || nextLayout === 'closing'
                            ? ['Key takeaway']
                            : undefined),
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-sm text-neutral-800 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-100"
                  >
                    <option value="title">Title</option>
                    <option value="bullets">Bullets</option>
                    <option value="two-column">Two Column</option>
                    <option value="metrics">Metrics</option>
                    <option value="quote">Quote</option>
                    <option value="closing">Closing</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="slide-subtitle-edit" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Subtitle
                </label>
                <input
                  id="slide-subtitle-edit"
                  type="text"
                  value={currentSlide.subtitle ?? ''}
                  onChange={(e) => updateCurrentSlide({ subtitle: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-sm text-neutral-800 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
                />
              </div>
              {currentSlide.bullets && (
                <div>
                  <label htmlFor="slide-bullets-edit" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    Bullet points (one per line)
                  </label>
                  <textarea
                    id="slide-bullets-edit"
                    rows={4}
                    value={currentSlide.bullets.join('\n')}
                    onChange={(e) =>
                      updateCurrentSlide({
                        bullets: e.target.value.split('\n').filter((line) => line.trim().length > 0),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-neutral-200 bg-white p-2.5 text-sm text-neutral-800 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
                  />
                </div>
              )}
              <div>
                <label htmlFor="slide-notes-edit" className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Speaker notes
                </label>
                <textarea
                  id="slide-notes-edit"
                  rows={2}
                  value={currentSlide.speakerNotes ?? ''}
                  onChange={(e) => updateCurrentSlide({ speakerNotes: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-neutral-200 bg-white p-2.5 text-xs text-neutral-700 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-300"
                />
              </div>
            </div>
          ) : (
            currentSlide.speakerNotes && (
              <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/70 px-4 py-3 dark:border-neutral-800 dark:bg-[#171717]">
                <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Speaker notes</p>
                <p className="mt-1 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                  {currentSlide.speakerNotes}
                </p>
              </div>
            )
          )}

          {/* Slide Filmstrip */}
          <div className="grid grid-cols-3 gap-2 pt-1 sm:grid-cols-5">
            {deck.slides.map((slide, idx) => {
              const selected = idx === safeIndex;
              const pinCount = comments.filter((c) => !c.resolved && c.slideIndex === idx).length;
              return (
                <button
                  key={slide.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Select slide ${idx + 1}: ${slide.title}`}
                  aria-current={selected ? 'true' : undefined}
                  className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition-colors ${
                    selected
                      ? 'border-teal-700 bg-neutral-100 dark:border-teal-400 dark:bg-neutral-800'
                      : 'border-neutral-200 bg-white hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#222222] dark:hover:border-neutral-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[10px] text-neutral-400 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {pinCount > 0 && (
                      <span className="font-mono text-[10px] font-semibold text-teal-700 tabular-nums dark:text-teal-400">
                        {pinCount}
                      </span>
                    )}
                  </div>
                  <span className="mt-1.5 line-clamp-2 text-[11px] font-medium leading-snug text-neutral-800 dark:text-neutral-200">
                    {slide.title}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Fullscreen Presenter Modal */}
      {isPresenting && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Presenting ${deck.title}`}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-neutral-950 p-6"
        >
          <div className="mb-4 flex w-full max-w-5xl items-center justify-between text-xs text-neutral-400">
            <span>
              {deck.title} · Slide {safeIndex + 1} of {deck.slides.length}
            </span>
            <button
              type="button"
              onClick={() => setIsPresenting(false)}
              aria-label="Exit presentation mode"
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-white hover:bg-white/20"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Exit</span>
            </button>
          </div>

          <div className="w-full max-w-5xl">
            <SlideCanvas
              slide={currentSlide}
              deckTitle={deck.title}
              index={safeIndex}
              total={deck.slides.length}
              palette={palette}
              large
            />
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              disabled={safeIndex === 0}
              aria-label="Previous slide in presentation"
              className="rounded-lg bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 disabled:opacity-35"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.min(deck.slides.length - 1, i + 1))}
              disabled={safeIndex === deck.slides.length - 1}
              aria-label="Next slide in presentation"
              className="rounded-lg bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 disabled:opacity-35"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function SlideCanvas({
  slide,
  deckTitle,
  index,
  total,
  palette,
  large = false,
}: {
  slide: SlideItem;
  deckTitle: string;
  index: number;
  total: number;
  palette: (typeof SLIDE_THEMES)[SlideThemeId];
  large?: boolean;
}) {
  const bgStyle = {
    backgroundColor: `#${palette.bgHex}`,
    color: `#${palette.inkHex}`,
    borderColor: `#${palette.borderHex}`,
  };

  const mutedStyle = { color: `#${palette.mutedHex}` };
  const accentStyle = { color: `#${palette.accentHex}` };
  const surfaceStyle = {
    backgroundColor: `#${palette.surfaceHex}`,
    borderColor: `#${palette.borderHex}`,
  };

  return (
    <div
      style={bgStyle}
      className={`relative flex aspect-16/9 w-full flex-col justify-between overflow-hidden rounded-2xl border shadow-xs ${
        large ? 'p-12 sm:p-16' : 'p-6 sm:p-8'
      }`}
    >
      {slide.layout === 'title' ? (
        <div className="my-auto space-y-4">
          <div
            className="h-1 w-14 rounded-full"
            style={{ backgroundColor: `#${palette.accentHex}` }}
          />
          <h3
            className={`font-semibold tracking-tight text-balance ${
              large ? 'text-4xl sm:text-5xl' : 'text-2xl sm:text-3xl'
            }`}
          >
            {slide.title}
          </h3>
          {slide.subtitle && (
            <p className={large ? 'max-w-2xl text-lg' : 'max-w-lg text-sm'} style={mutedStyle}>
              {slide.subtitle}
            </p>
          )}
        </div>
      ) : (
        <>
          <div>
            <h3
              className={`font-semibold tracking-tight ${
                large ? 'text-3xl' : 'text-lg sm:text-xl'
              }`}
            >
              {slide.title}
            </h3>
            {slide.subtitle && (
              <p className={large ? 'mt-1.5 text-base' : 'mt-1 text-xs'} style={mutedStyle}>
                {slide.subtitle}
              </p>
            )}
          </div>

          <div className="my-auto py-3">
            {slide.layout === 'metrics' && slide.metrics && slide.metrics.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {slide.metrics.slice(0, 3).map((metric, idx) => (
                  <div key={idx} style={surfaceStyle} className="rounded-xl border p-4">
                    <p
                      style={accentStyle}
                      className={`font-semibold tabular-nums ${large ? 'text-3xl' : 'text-xl'}`}
                    >
                      {metric.value}
                    </p>
                    <p className={`mt-1.5 font-medium ${large ? 'text-sm' : 'text-xs'}`}>
                      {metric.label}
                    </p>
                    {metric.note && (
                      <p className="mt-1 text-[11px]" style={mutedStyle}>
                        {metric.note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : slide.layout === 'two-column' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div style={surfaceStyle} className="rounded-xl border p-4">
                  <ul className={`space-y-2 ${large ? 'text-sm' : 'text-xs'}`}>
                    {(slide.bullets ?? []).map((b, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span style={accentStyle} aria-hidden="true">
                          •
                        </span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div style={surfaceStyle} className="rounded-xl border p-4">
                  {slide.rightTitle && (
                    <p
                      style={accentStyle}
                      className={`mb-2 font-semibold ${large ? 'text-sm' : 'text-xs'}`}
                    >
                      {slide.rightTitle}
                    </p>
                  )}
                  <ul className={`space-y-2 ${large ? 'text-sm' : 'text-xs'}`}>
                    {(slide.rightBullets ?? []).map((b, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span style={accentStyle} aria-hidden="true">
                          •
                        </span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : slide.layout === 'quote' && slide.quote ? (
              <div className="px-2">
                <p className={`italic leading-relaxed ${large ? 'text-2xl' : 'text-base'}`}>
                  “{slide.quote}”
                </p>
                {slide.quoteAuthor && (
                  <p style={accentStyle} className="mt-3 text-xs font-semibold">
                    — {slide.quoteAuthor}
                  </p>
                )}
              </div>
            ) : (
              <ul className={`space-y-2.5 ${large ? 'text-base' : 'text-xs sm:text-sm'}`}>
                {(slide.bullets ?? []).map((b, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 leading-snug">
                    <span style={accentStyle} aria-hidden="true">
                      •
                    </span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div
            className="flex items-center justify-between text-[10px] tabular-nums"
            style={mutedStyle}
          >
            <span className="truncate">{deckTitle}</span>
            <span>
              {index + 1} / {total}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                IMAGE STUDIO                                */
/* -------------------------------------------------------------------------- */

const VISUAL_STYLE_PRESETS = [
  'Editorial Vector',
  'Minimal Diagram',
  'Architectural Blueprint',
  'Botanical Print',
];

function VisualStudioView({
  visual,
  annotating,
  comments,
  pendingPin,
  activeCommentId,
  onToggleAnnotate,
  onPlacePin,
  onSelectComment,
  onClose,
  onIterate,
  onNotify,
  isRefining,
}: {
  visual: VisualArtifact;
  annotating: boolean;
  comments: ArtifactComment[];
  pendingPin: PendingAnnotation | null;
  activeCommentId: string | null;
  onToggleAnnotate: () => void;
  onPlacePin: (coords: { x: number; y: number }) => void;
  onSelectComment: (comment: ArtifactComment) => void;
  onClose: () => void;
  onIterate?: (visual: VisualArtifact, nextPrompt: string, nextStyle?: string) => Promise<void>;
  onNotify?: (message: string) => void;
  isRefining: boolean;
}) {
  const [promptDraft, setPromptDraft] = useState(visual.prompt);
  const [styleDraft, setStyleDraft] = useState(visual.style || 'Editorial Vector');
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPromptDraft(visual.prompt);
    setStyleDraft(visual.style || 'Editorial Vector');
  }, [visual.id, visual.prompt, visual.style]);

  const safeSvg = sanitizeSvgMarkup(visual.svgMarkup, visual.aspectRatio);

  const handleDownloadPng = async () => {
    setExportingPng(true);
    setError(null);
    try {
      await exportVisualToPng(visual);
      onNotify?.('Downloaded 2x .png');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PNG export failed.');
    } finally {
      setExportingPng(false);
    }
  };

  return (
    <>
      <div className="flex h-14 shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-neutral-200/70 px-4 dark:border-neutral-800/80">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {visual.title}
          </h2>
          <p className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
            {visual.style} · {visual.aspectRatio}
          </p>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleAnnotate}
            aria-pressed={annotating}
            aria-label="Annotate image with comment pins"
            title="Annotate"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              annotating
                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/50 dark:text-teal-300'
                : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'
            }`}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{annotating ? 'Annotating' : 'Annotate'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportVisualToSvg(visual);
              onNotify?.('Downloaded .svg');
            }}
            aria-label="Download SVG vector"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>.svg</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={exportingPng}
            aria-label="Download high resolution PNG"
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white hover:bg-neutral-700 disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingPng ? 'Rendering...' : '.png'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Image Studio"
            title="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-5">
          <CanvasAnnotationLayer
            annotating={annotating}
            comments={comments}
            pendingPin={pendingPin}
            activeCommentId={activeCommentId}
            onPlacePin={onPlacePin}
            onSelectComment={onSelectComment}
          >
            <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900">
              <img
                src={svgToDataUrl(safeSvg)}
                alt={visual.title}
                className="h-auto w-full object-contain"
              />
            </div>
          </CanvasAnnotationLayer>

          {error && (
            <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Color Palette Swatches */}
          {visual.palette.length > 0 && (
            <div>
              <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Palette</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {visual.palette.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(hex);
                        setCopiedHex(hex);
                        onNotify?.(`Copied ${hex}`);
                        window.setTimeout(() => setCopiedHex(null), 1500);
                      } catch {
                        // ignore
                      }
                    }}
                    aria-label={`Copy color ${hex}`}
                    className="inline-flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-mono text-neutral-700 hover:border-neutral-300 dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-sm border border-black/10"
                      style={{ backgroundColor: hex }}
                    />
                    <span>{copiedHex === hex ? 'Copied' : hex}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Iterate Prompt */}
          {onIterate && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (promptDraft.trim()) {
                  void onIterate(visual, promptDraft.trim(), styleDraft);
                }
              }}
              className="space-y-3 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-[#171717]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="visual-iterate-prompt"
                  className="text-xs font-medium text-neutral-600 dark:text-neutral-400"
                >
                  Adjust prompt & regenerate
                </label>
                <select
                  aria-label="Image style preset"
                  value={styleDraft}
                  onChange={(e) => setStyleDraft(e.target.value)}
                  className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
                >
                  {VISUAL_STYLE_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                id="visual-iterate-prompt"
                rows={2}
                value={promptDraft}
                onChange={(e) => setPromptDraft(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 bg-white p-2.5 text-sm text-neutral-900 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-100"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isRefining || !promptDraft.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRefining ? 'animate-spin' : ''}`} />
                  <span>{isRefining ? 'Regenerating...' : 'Regenerate'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 HTML STUDIO                                */
/* -------------------------------------------------------------------------- */

function HtmlStudioView({
  htmlArt,
  annotating,
  comments,
  pendingPin,
  activeCommentId,
  onToggleAnnotate,
  onPlacePin,
  onRequestComment,
  onSelectComment,
  onChange,
  onClose,
  onNotify,
}: {
  htmlArt: HtmlArtifact;
  annotating: boolean;
  comments: ArtifactComment[];
  pendingPin: PendingAnnotation | null;
  activeCommentId: string | null;
  onToggleAnnotate: () => void;
  onPlacePin: (coords: { x: number; y: number }) => void;
  onRequestComment: (draft: PendingAnnotation) => void;
  onSelectComment: (comment: ArtifactComment) => void;
  onChange: (next: HtmlArtifact) => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
}) {
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(htmlArt.html);
      setCopied(true);
      onNotify?.('HTML copied');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <>
      <div className="flex h-14 shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-neutral-200/70 px-4 dark:border-neutral-800/80">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              aria-pressed={viewMode === 'preview'}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                viewMode === 'preview'
                  ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2A2A2A] dark:text-white'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('code')}
              aria-pressed={viewMode === 'code'}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                viewMode === 'code'
                  ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2A2A2A] dark:text-white'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Code</span>
            </button>
          </div>

          {viewMode === 'preview' && (
            <div className="hidden items-center gap-0.5 rounded-lg bg-neutral-100 p-1 xl:flex dark:bg-neutral-800">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                aria-label="Desktop preview width"
                aria-pressed={viewport === 'desktop'}
                className={`rounded-md p-1 transition-colors ${
                  viewport === 'desktop'
                    ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2A2A2A] dark:text-white'
                    : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                aria-label="Mobile preview width"
                aria-pressed={viewport === 'mobile'}
                className={`rounded-md p-1 transition-colors ${
                  viewport === 'mobile'
                    ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2A2A2A] dark:text-white'
                    : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (viewMode === 'code') {
                onRequestComment({ targetLabel: `HTML code · ${htmlArt.title}` });
              } else {
                onToggleAnnotate();
              }
            }}
            aria-pressed={viewMode === 'preview' ? annotating : undefined}
            aria-label="Annotate HTML page"
            title="Annotate"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              annotating && viewMode === 'preview'
                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/50 dark:text-teal-300'
                : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'
            }`}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{annotating && viewMode === 'preview' ? 'Annotating' : 'Annotate'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy HTML source"
            title="Copy"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              exportHtmlArtifact(htmlArt);
              onNotify?.('Downloaded .html');
            }}
            aria-label="Download HTML file"
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>.html</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close HTML Studio"
            title="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Sub-header metadata */}
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200/70 bg-neutral-50/70 px-4 py-2 text-xs dark:border-neutral-800 dark:bg-[#171717]">
        <div className="min-w-0">
          <p className="truncate font-medium text-neutral-800 dark:text-neutral-200">{htmlArt.title}</p>
          {htmlArt.subtitle && (
            <p className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
              {htmlArt.subtitle}
            </p>
          )}
        </div>
        <span className="shrink-0 font-mono text-[11px] text-neutral-400 tabular-nums">
          {htmlArt.html.split('\n').length} lines
        </span>
      </div>

      {/* Live Sandboxed Preview or Code Editor */}
      {viewMode === 'preview' ? (
        <div className="flex flex-1 flex-col items-center overflow-y-auto bg-neutral-100/80 p-4 dark:bg-[#141414]">
          <div
            className={`flex h-full min-h-[460px] w-full flex-col transition-all ${
              viewport === 'mobile' ? 'max-w-[390px]' : 'max-w-full'
            }`}
          >
            <CanvasAnnotationLayer
              annotating={annotating}
              comments={comments}
              pendingPin={pendingPin}
              activeCommentId={activeCommentId}
              onPlacePin={onPlacePin}
              onSelectComment={onSelectComment}
            >
              <div className="h-[calc(100dvh-230px)] min-h-[420px] w-full overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs dark:border-neutral-800">
                <iframe
                  title={`Live preview of ${htmlArt.title}`}
                  sandbox="allow-scripts"
                  srcDoc={htmlArt.html}
                  className="h-full w-full border-0 bg-white"
                />
              </div>
            </CanvasAnnotationLayer>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <label htmlFor="html-code-editor" className="sr-only">
            HTML source code
          </label>
          <textarea
            id="html-code-editor"
            value={htmlArt.html}
            onChange={(e) => onChange({ ...htmlArt, html: e.target.value, updatedAt: Date.now() })}
            spellCheck={false}
            className="h-full min-h-[460px] w-full resize-none rounded-xl border border-neutral-200 bg-neutral-50 p-4 font-mono text-xs leading-relaxed text-neutral-800 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#171717] dark:text-neutral-200"
          />
        </div>
      )}
    </>
  );
}
