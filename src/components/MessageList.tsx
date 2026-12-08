import { useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  FileText,
  Globe,
  Image as ImageIcon,
  Pencil,
  Presentation,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ChatMessage, SearchReference, StudioArtifact } from '../types/chat';
import { computeDocumentStats, formatFileSize, isPdfAttachment } from '../utils/chatLogic';
import { sanitizeSvgMarkup, svgToDataUrl } from '../utils/svgSanitizer';
import { AssistantMetaBlocks } from './AssistantMetaBlocks';
import { MarkdownRenderer } from './MarkdownRenderer';
import { LumaMark } from './LumaMark';

interface MessageListProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  activeArtifactId: string | null;
  highlightedMessageId?: string | null;
  expandedActivityById: Record<string, boolean>;
  onToggleActivityExpanded: (messageId: string) => void;
  activeSourcesMessageId: string | null;
  onOpenSources: (messageId: string, ref?: SearchReference) => void;
  onOpenArtifact: (artifact: StudioArtifact) => void;
  onRegenerate: (assistantMessageId: string) => void;
  onEditUserMessage: (messageId: string, nextContent: string) => void;
  skippedPdfMessages: ReadonlySet<string>;
  onSkipSavedPdfs: (messageId: string) => void;
  onNotify?: (message: string) => void;
}

export function MessageList({
  messages,
  isStreaming,
  activeArtifactId,
  highlightedMessageId = null,
  expandedActivityById,
  onToggleActivityExpanded,
  activeSourcesMessageId,
  onOpenSources,
  onOpenArtifact,
  onRegenerate,
  onEditUserMessage,
  skippedPdfMessages,
  onSkipSavedPdfs,
  onNotify,
}: MessageListProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{ src: string; name: string } | null>(null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onNotify?.('Copied to clipboard');
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleSpeak = (id: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/[#*_`]/g, ''));
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="mx-auto w-full max-w-[740px] space-y-7 pt-6 pr-10 pb-10 pl-4 sm:pr-12 sm:pl-6">
      {messages.map((msg, idx) => {
        const studioRevisionSource = msg.studioRevisionSourceMessageId
          ? messages.find((entry) => entry.id === msg.studioRevisionSourceMessageId)?.artifact
          : undefined;
        const isLast = idx === messages.length - 1;
        const isCurrentlyStreaming = isStreaming && isLast && msg.role === 'assistant';

        if (msg.role === 'user') {
          const canEdit = !msg.studioRevisionSourceMessageId;
          const isEditing = canEdit && editingId === msg.id;
          const isHighlighted = highlightedMessageId === msg.id;

          return (
            <div
              key={msg.id}
              data-message-id={msg.id}
              data-message-turn="user"
              className="group flex scroll-mt-6 flex-col items-end"
            >
              {isEditing ? (
                <div className="w-full max-w-[85%] rounded-2xl border border-neutral-300 bg-white p-3 shadow-xs dark:border-neutral-600 dark:bg-[#2A2A2A]">
                  <label htmlFor={`edit-msg-${msg.id}`} className="sr-only">
                    Edit message
                  </label>
                  <textarea
                    id={`edit-msg-${msg.id}`}
                    rows={3}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-neutral-900 focus:outline-none dark:text-neutral-100"
                  />
                  <div className="mt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = editDraft.trim();
                        if (trimmed) {
                          onEditUserMessage(msg.id, trimmed);
                        }
                        setEditingId(null);
                      }}
                      className="rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                    >
                      Save & send
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {msg.attachments?.some((file) => isPdfAttachment(file.name, file.mimeType)) && (
                    <div className="mb-2 max-w-[85%] text-right text-xs text-neutral-600 dark:text-neutral-300">
                      {skippedPdfMessages.has(msg.id) ? (
                        <p role="status">PDF skipped for this session. The saved attachment is unchanged.</p>
                      ) : (
                        <button
                          type="button"
                          disabled={isStreaming}
                          onClick={() => onSkipSavedPdfs(msg.id)}
                          className="underline underline-offset-2 disabled:opacity-50"
                        >
                          Skip PDF attachments for this session
                        </button>
                      )}
                    </div>
                  )}
                  {/* Attached files */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mb-2 flex max-w-[85%] flex-wrap justify-end gap-2">
                      {msg.attachments.map((att) =>
                        att.kind === 'image' && att.previewUrl ? (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() => setLightboxImage({ src: att.previewUrl!, name: att.name })}
                            aria-label={`View attached image ${att.name}`}
                            className="overflow-hidden rounded-2xl border border-neutral-200 transition-opacity hover:opacity-90 dark:border-neutral-700"
                          >
                            <img
                              src={att.previewUrl}
                              alt={att.name}
                              className="max-h-48 max-w-[240px] object-cover"
                            />
                          </button>
                        ) : (
                          <div
                            key={att.id}
                            className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-700 dark:border-neutral-700 dark:bg-[#2A2A2A] dark:text-neutral-200"
                          >
                            <FileText className="h-4 w-4 shrink-0 text-neutral-500" />
                            <span className="max-w-[180px] truncate font-medium">{att.name}</span>
                            <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                              {formatFileSize(att.size)}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {msg.content && (
                    <div
                      className={`max-w-[82%] rounded-[22px] bg-[#F4F4F4] px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-neutral-900 transition-shadow duration-300 dark:bg-[#2F2F2F] dark:text-[#ECECEC] ${
                        isHighlighted
                          ? 'ring-2 ring-teal-700/60 ring-offset-2 ring-offset-white dark:ring-teal-400/60 dark:ring-offset-[#212121]'
                          : ''
                      }`}
                    >
                      {msg.content}
                    </div>
                  )}

                  <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(msg.id);
                          setEditDraft(msg.content);
                        }}
                        aria-label="Edit message"
                        title="Edit message"
                        className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.content)}
                      aria-label="Copy message"
                      title="Copy"
                      className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                    >
                      {copiedId === msg.id ? <Check className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        }

        // Assistant message with expandable Perplexity-style activity, sources & rich UI blocks
        const hasRefs = Boolean(msg.references && msg.references.length > 0);
        const hasSteps = Boolean(msg.activitySteps && msg.activitySteps.length > 0);
        const isStopped = !isCurrentlyStreaming && msg.streamStatus === 'stopped';
        const isInterrupted =
          !isCurrentlyStreaming &&
          (msg.streamStatus === 'interrupted' ||
            (Boolean(msg.error) && /interrupted before completion/i.test(msg.error ?? '')));
        const hasMeta =
          hasSteps ||
          isCurrentlyStreaming ||
          isStopped ||
          typeof msg.thinkingDurationMs === 'number' ||
          Boolean(msg.searchQueries && msg.searchQueries.length > 0) ||
          hasRefs;

        const isActivityExpanded = Boolean(expandedActivityById[msg.id]);
        const isSourcesOpenForMsg = activeSourcesMessageId === msg.id;

        return (
          <article key={msg.id} className="group flex items-start gap-3.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-neutral-200/80 bg-white text-teal-700 dark:border-neutral-700/80 dark:bg-[#262626] dark:text-teal-400">
              <LumaMark className="h-3.5 w-3.5" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="w-full min-w-0 text-neutral-900 dark:text-[#ECECEC]">
                {hasMeta && (
                  <AssistantMetaBlocks
                    messageId={msg.id}
                    thinkingDurationMs={msg.thinkingDurationMs}
                    startedAt={msg.startedAt}
                    activitySteps={msg.activitySteps}
                    searchQueries={msg.searchQueries}
                    references={msg.references}
                    isStreaming={isCurrentlyStreaming}
                    hasAnswerContent={Boolean(msg.content)}
                    streamStatus={msg.streamStatus}
                    expanded={isActivityExpanded}
                    onToggleExpanded={() => onToggleActivityExpanded(msg.id)}
                    sourcesOpen={isSourcesOpenForMsg}
                    onSelectSource={(ref) => onOpenSources(msg.id, ref)}
                    onOpenSourcesPanel={() => onOpenSources(msg.id)}
                  />
                )}

                {msg.error ? (
                  <>
                    {msg.content && (
                      <MarkdownRenderer
                        content={msg.content}
                        references={msg.references}
                      />
                    )}
                    <div
                      role="alert"
                      className="mt-2 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50/80 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">
                          {isInterrupted
                            ? msg.content
                              ? 'Response interrupted (partial answer above)'
                              : 'Response interrupted before completion'
                            : msg.content
                              ? 'Response failed (partial answer above)'
                              : 'Could not complete response'}
                        </p>
                        <p className="mt-0.5 text-xs opacity-90">{msg.error}</p>
                        {msg.studioRevisionSourceMessageId && (
                          <p className="mt-0.5 text-xs opacity-90">
                            {studioRevisionSource
                              ? 'To retry, open Studio and send the open comments again.'
                              : 'The original artifact is no longer available in this chat.'}
                          </p>
                        )}
                        {(!msg.studioRevisionSourceMessageId || studioRevisionSource) && (
                          <button
                            type="button"
                            onClick={() => studioRevisionSource ? onOpenArtifact(studioRevisionSource) : onRegenerate(msg.id)}
                            disabled={isStreaming}
                            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200 dark:hover:bg-red-900/50"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{studioRevisionSource ? 'Open Studio to retry' : 'Try again'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    {msg.content ? (
                      <MarkdownRenderer
                        content={msg.content}
                        references={msg.references}
                        citationSupports={msg.streamStatus === 'done' ? msg.citationSupports : undefined}
                        onSelectCitation={(ref) => onOpenSources(msg.id, ref)}
                      />
                    ) : isCurrentlyStreaming ? (
                      <div className="space-y-2.5 py-1" aria-label="Generating response">
                        <div className="h-3.5 w-3/4 animate-pulse rounded-md bg-neutral-200/80 dark:bg-neutral-800" />
                        <div className="h-3.5 w-1/2 animate-pulse rounded-md bg-neutral-200/60 dark:bg-neutral-800/80" />
                      </div>
                    ) : null}

                    {isStopped && (
                      <div
                        role="status"
                        className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-amber-200/90 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                      >
                        <span className="font-medium">
                          {msg.content
                            ? 'Response stopped (partial answer above)'
                            : 'Response stopped'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRegenerate(msg.id)}
                          disabled={isStreaming}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Try again</span>
                        </button>
                      </div>
                    )}

                    {/* Studio Artifact Card (Document, Slide Deck, HTML, or Visual) */}
                    {msg.artifact && (
                      <ArtifactCard
                        artifact={msg.artifact}
                        isActive={activeArtifactId === msg.artifact.id}
                        onOpen={() => onOpenArtifact(msg.artifact!)}
                      />
                    )}
                  </>
                )}
              </div>

              {/* Quiet Action Bar */}
              {!isCurrentlyStreaming && !msg.error && !isStopped && msg.content && (
                <div className="mt-2 flex flex-wrap items-center gap-0.5 text-neutral-400">
                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.content)}
                    aria-label="Copy response"
                    title="Copy"
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors hover:bg-neutral-100 hover:text-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                        <span className="text-teal-700 dark:text-teal-400">Copied</span>
                      </>
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {!msg.studioRevisionSourceMessageId && (
                    <button
                      type="button"
                      onClick={() => onRegenerate(msg.id)}
                      aria-label="Regenerate response"
                      title="Regenerate"
                      className="rounded-lg p-1.5 transition-colors hover:bg-neutral-100 hover:text-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSpeak(msg.id, msg.content)}
                    aria-label={speakingId === msg.id ? 'Stop reading aloud' : 'Read response aloud'}
                    title={speakingId === msg.id ? 'Stop reading' : 'Read aloud'}
                    className="rounded-lg p-1.5 transition-colors hover:bg-neutral-100 hover:text-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                  >
                    {speakingId === msg.id ? <VolumeX className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" /> : <Volume2 className="h-3.5 w-3.5" />}
                  </button>
                  {hasRefs && (
                    <button
                      type="button"
                      onClick={() => onOpenSources(msg.id)}
                      aria-label="Open sources panel"
                      className={`ml-1 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                        isSourcesOpenForMsg
                          ? 'bg-neutral-100 text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100'
                          : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200'
                      }`}
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span>Sources ({msg.references!.length})</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </article>
        );
      })}

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview of ${lightboxImage.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6"
        >
          <div className="relative max-h-[90vh] max-w-4xl">
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Close image preview"
              className="absolute -top-10 right-0 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={lightboxImage.src}
              alt={lightboxImage.name}
              className="max-h-[85vh] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ArtifactCard({
  artifact,
  isActive,
  onOpen,
}: {
  artifact: StudioArtifact;
  isActive: boolean;
  onOpen: () => void;
}) {
  const openComments = (artifact.comments ?? []).filter((c) => !c.resolved).length;
  const commentSuffix = openComments > 0 ? ` · ${openComments} comment${openComments === 1 ? '' : 's'}` : '';

  if (artifact.type === 'visual') {
    const safeSvg = sanitizeSvgMarkup(artifact.svgMarkup, artifact.aspectRatio);
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open image ${artifact.title} in Image Studio`}
        className={`mt-4 flex w-full max-w-sm flex-col overflow-hidden rounded-2xl border text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
          isActive
            ? 'border-teal-700/70 bg-neutral-50 dark:border-teal-400/60 dark:bg-[#2A2A2A]'
            : 'border-neutral-200 bg-white hover:border-neutral-300 dark:border-neutral-700 dark:bg-[#262626] dark:hover:border-neutral-600'
        }`}
      >
        <div className="aspect-4/3 max-h-56 w-full overflow-hidden border-b border-neutral-200/80 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">
          <img
            src={svgToDataUrl(safeSvg)}
            alt={artifact.title}
            className="h-full w-full object-contain"
          />
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {artifact.title}
            </p>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              {artifact.style} · {artifact.aspectRatio}
              {commentSuffix}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400">
            <span>{isActive ? 'Viewing' : 'Open'}</span>
            {!isActive && <ArrowUpRight className="h-3.5 w-3.5" />}
          </span>
        </div>
      </button>
    );
  }

  const meta =
    artifact.type === 'slides'
      ? `${artifact.slides.length} slides · PPT ready${commentSuffix}`
      : artifact.type === 'html'
        ? `${artifact.subtitle || 'Interactive HTML · Live preview'}${commentSuffix}`
        : `${computeDocumentStats(artifact.content).words} words · ${artifact.category}${commentSuffix}`;

  const Icon =
    artifact.type === 'slides'
      ? Presentation
      : artifact.type === 'html'
        ? Code2
        : artifact.type === 'document'
          ? FileText
          : ImageIcon;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${artifact.title} in studio`}
      className={`mt-4 flex w-full max-w-lg items-center justify-between gap-4 rounded-2xl border px-4 py-3.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
        isActive
          ? 'border-teal-700/70 bg-neutral-50 shadow-xs dark:border-teal-400/60 dark:bg-[#2A2A2A]'
          : 'border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50/70 dark:border-neutral-700 dark:bg-[#262626] dark:hover:border-neutral-600 dark:hover:bg-[#2B2B2B]'
      }`}
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {artifact.title}
          </p>
          <p className="mt-0.5 truncate text-xs text-neutral-500 tabular-nums dark:text-neutral-400">
            {meta}
          </p>
        </div>
      </div>
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap text-teal-700 dark:text-teal-400">
        <span>{isActive ? 'Viewing' : 'Open'}</span>
        {!isActive && <ArrowUpRight className="h-3.5 w-3.5" />}
      </span>
    </button>
  );
}
