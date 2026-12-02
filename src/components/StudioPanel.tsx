import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  FileDown,
  Maximize2,
  Minimize2,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DocumentArtifact,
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
  exportSlideDeckToPptx,
  exportVisualToPng,
  exportVisualToSvg,
  SLIDE_THEMES,
} from '../utils/exporters';
import { sanitizeSvgMarkup, svgToDataUrl } from '../utils/svgSanitizer';
import { MarkdownRenderer } from './MarkdownRenderer';

interface StudioPanelProps {
  artifact: StudioArtifact;
  widthPercent?: number;
  onUpdateArtifact: (updated: StudioArtifact) => void;
  onClose: () => void;
  onRefineDocument?: (doc: DocumentArtifact, instruction: string) => Promise<void>;
  onIterateVisual?: (visual: VisualArtifact, nextPrompt: string, nextStyle?: string) => Promise<void>;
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
  onNotify,
  isRefining = false,
}: StudioPanelProps) {
  return (
    <section
      aria-label={
        artifact.type === 'document'
          ? 'Document Studio'
          : artifact.type === 'slides'
            ? 'Slides Studio'
            : 'Visual Studio'
      }
      style={widthPercent ? { ['--studio-w' as string]: `${widthPercent}%` } : undefined}
      className="fixed inset-0 z-30 flex h-full w-full flex-col border-l border-neutral-200 bg-white lg:static lg:z-auto lg:w-[var(--studio-w,52%)] lg:shrink-0 dark:border-neutral-800 dark:bg-[#1C1C1C]"
    >
      {artifact.type === 'document' && (
        <DocumentStudioView
          doc={artifact}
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
          onChange={onUpdateArtifact}
          onClose={onClose}
          onNotify={onNotify}
        />
      )}
      {artifact.type === 'visual' && (
        <VisualStudioView
          visual={artifact}
          onClose={onClose}
          onIterate={onIterateVisual}
          onNotify={onNotify}
          isRefining={isRefining}
        />
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 DOC STUDIO                                 */
/* -------------------------------------------------------------------------- */

function DocumentStudioView({
  doc,
  onChange,
  onClose,
  onRefine,
  onNotify,
  isRefining,
}: {
  doc: DocumentArtifact;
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

  return (
    <>
      {/* Studio Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
        <div className="flex items-center gap-1 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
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

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy document markdown"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={() => exportDocumentToMarkdown(doc)}
            aria-label="Download Markdown file"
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-white hover:bg-neutral-700 disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Exporting...' : '.docx'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Print or save PDF"
            title="Print / Save PDF"
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 sm:inline-flex dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <Printer className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Document Studio"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick AI Refinement Strip */}
      {onRefine && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200/70 bg-neutral-50/70 px-4 py-2 text-xs dark:border-neutral-800 dark:bg-[#171717]">
          <div className="flex flex-wrap items-center gap-1.5">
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
      <div className="flex-1 overflow-y-auto px-6 py-7 sm:px-10">
        <div className="mx-auto max-w-2xl">
          {mode === 'preview' ? (
            <>
              <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                {doc.category}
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
/*                                SLIDES STUDIO                               */
/* -------------------------------------------------------------------------- */

function SlideDeckStudioView({
  deck,
  onChange,
  onClose,
  onNotify,
}: {
  deck: SlideDeckArtifact;
  onChange: (next: SlideDeckArtifact) => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isEditingSlide, setIsEditingSlide] = useState(false);
  const [isPresenting, setIsPresenting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const safeIndex = Math.min(activeIndex, Math.max(0, deck.slides.length - 1));
  const currentSlide = deck.slides[safeIndex];
  const palette = SLIDE_THEMES[deck.theme] ?? SLIDE_THEMES.editorial;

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
      {/* Slides Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {deck.title}
          </h2>
          <p className="font-mono text-[11px] text-neutral-500 tabular-nums dark:text-neutral-400">
            Slide {safeIndex + 1} of {deck.slides.length} · 16:9 Widescreen
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsEditingSlide((prev) => !prev)}
            aria-pressed={isEditingSlide}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              isEditingSlide
                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/50 dark:text-teal-300'
                : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>{isEditingSlide ? 'Done' : 'Edit slide'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPresenting(true)}
            aria-label="Present slide deck fullscreen"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Present</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPptx}
            disabled={exporting}
            aria-label="Download PowerPoint presentation"
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-white hover:bg-neutral-700 disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Building...' : '.pptx'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Slides Studio"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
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

      {/* Main Slide Canvas + Editor */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-2xl space-y-4">
          {/* 16:9 Live Slide Stage */}
          <SlideCanvas
            slide={currentSlide}
            deckTitle={deck.title}
            index={safeIndex}
            total={deck.slides.length}
            palette={palette}
          />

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
                  <span className="font-mono text-[10px] text-neutral-400 tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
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
/*                                VISUAL STUDIO                               */
/* -------------------------------------------------------------------------- */

const VISUAL_STYLE_PRESETS = [
  'Editorial Vector',
  'Minimal Diagram',
  'Architectural Blueprint',
  'Botanical Print',
];

function VisualStudioView({
  visual,
  onClose,
  onIterate,
  onNotify,
  isRefining,
}: {
  visual: VisualArtifact;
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {visual.title}
          </h2>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            {visual.style} · {visual.aspectRatio}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-white hover:bg-neutral-700 disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingPng ? 'Rendering...' : '.png'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Visual Studio"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-5">
          <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900">
            <img
              src={svgToDataUrl(safeSvg)}
              alt={visual.title}
              className="h-auto w-full object-contain"
            />
          </div>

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
                  aria-label="Visual style preset"
                  value={styleDraft}
                  onChange={(e) => setStyleDraft(e.target.value)}
                  className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-200"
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
                className="w-full resize-none rounded-xl border border-neutral-200 bg-white p-2.5 text-sm text-neutral-900 focus:border-teal-700 focus:outline-none dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-100"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isRefining || !promptDraft.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRefining ? 'animate-spin' : ''}`} />
                  <span>{isRefining ? 'Designing...' : 'Regenerate'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
