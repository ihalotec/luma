import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Presentation,
  Slash,
  Square,
  X,
} from 'lucide-react';
import type { Attachment, PromptTemplate, ToolMode } from '../types/chat';
import {
  formatFileSize,
  matchPromptTemplates,
  normalizeMimeType,
  PROMPT_TEMPLATES,
  validateFileForAttachment,
} from '../utils/chatLogic';

interface ChatComposerProps {
  value: string;
  onChange: (next: string) => void;
  toolMode: ToolMode;
  onToolModeChange: (mode: ToolMode) => void;
  visualAspectRatio: '1:1' | '4:3' | '16:9';
  onVisualAspectRatioChange: (ratio: '1:1' | '4:3' | '16:9') => void;
  slideCount: number;
  onSlideCountChange: (count: number) => void;
  attachments: Attachment[];
  onAddAttachments: (next: Attachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  isBusy: boolean;
  onSubmit: () => void;
  onStop: () => void;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  centered?: boolean;
}

const MODE_OPTIONS: Array<{
  id: ToolMode;
  label: string;
  placeholder: string;
  icon: typeof MessageSquare;
}> = [
  {
    id: 'chat',
    label: 'Chat',
    placeholder: 'Message Luma, drop a photo or document, or type / for templates...',
    icon: MessageSquare,
  },
  {
    id: 'doc',
    label: 'Write Doc',
    placeholder: 'Describe the brief, memo, report, or guide you want to draft...',
    icon: FileText,
  },
  {
    id: 'slides',
    label: 'Design Slides',
    placeholder: 'Describe your presentation topic, audience, or paste notes...',
    icon: Presentation,
  },
  {
    id: 'visual',
    label: 'Create Visual',
    placeholder: 'Describe an illustration, diagram, poster, or clean visual to design...',
    icon: ImageIcon,
  },
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function ChatComposer({
  value,
  onChange,
  toolMode,
  onToolModeChange,
  visualAspectRatio,
  onVisualAspectRatioChange,
  slideCount,
  onSlideCountChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  isBusy,
  onSubmit,
  onStop,
  inputRef,
  centered = false,
}: ChatComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = inputRef ?? internalRef;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [showTemplatesMenu, setShowTemplatesMenu] = useState(false);
  const [activeTemplateIdx, setActiveTemplateIdx] = useState(0);

  const slashMatches = useMemo(() => matchPromptTemplates(value), [value]);
  const visibleTemplates = showTemplatesMenu
    ? PROMPT_TEMPLATES
    : slashMatches;
  const isPopoverOpen = visibleTemplates.length > 0;

  useEffect(() => {
    setActiveTemplateIdx(0);
  }, [value, showTemplatesMenu]);

  // Auto-resize textarea cleanly up to 200px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value, textareaRef]);

  const activeModeConfig = MODE_OPTIONS.find((m) => m.id === toolMode) ?? MODE_OPTIONS[0];

  const processFiles = async (fileList: FileList | File[]) => {
    setUploadError(null);
    const files = Array.from(fileList);
    const accepted: Attachment[] = [];
    let currentCount = attachments.length;

    for (const file of files) {
      const check = validateFileForAttachment(file, currentCount);
      if (!check.valid) {
        setUploadError(check.error ?? 'Unable to attach file.');
        continue;
      }

      const mimeType = normalizeMimeType(file.type, file.name);
      const isTextLike =
        mimeType === 'text/plain' ||
        mimeType === 'text/markdown' ||
        mimeType === 'text/csv' ||
        mimeType === 'application/json';

      if (isTextLike) {
        const textContent = await file.text();
        accepted.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          mimeType,
          size: file.size,
          kind: 'document',
          textContent,
        });
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
          reader.readAsDataURL(file);
        });
        const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        accepted.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          mimeType,
          size: file.size,
          kind: check.kind === 'image' ? 'image' : 'document',
          base64Data,
          previewUrl: check.kind === 'image' ? dataUrl : undefined,
        });
      }
      currentCount += 1;
    }

    if (accepted.length > 0) {
      onAddAttachments(accepted);
    }
  };

  const applyTemplate = (tpl: PromptTemplate) => {
    onToolModeChange(tpl.toolMode);
    onChange(tpl.prompt);
    setShowTemplatesMenu(false);
    textareaRef.current?.focus();
  };

  const toggleVoiceInput = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setUploadError('Voice dictation is not supported in this browser.');
      return;
    }

    setUploadError(null);
    const recognition = new SpeechRec();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      const lastResult = event.results[event.results.length - 1];
      const transcript = lastResult?.[0]?.transcript?.trim();
      if (transcript) {
        onChange(value ? `${value.trimEnd()} ${transcript}` : transcript);
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
      setUploadError('Microphone input could not be captured. Check browser permissions.');
    };
    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const canSend = !isBusy && (value.trim().length > 0 || attachments.length > 0);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isPopoverOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveTemplateIdx((prev) => (prev + 1) % visibleTemplates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveTemplateIdx((prev) => (prev - 1 + visibleTemplates.length) % visibleTemplates.length);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        applyTemplate(visibleTemplates[activeTemplateIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowTemplatesMenu(false);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSend) {
        onSubmit();
      }
    }
  };

  return (
    <div className={`relative mx-auto w-full ${centered ? 'max-w-3xl' : 'max-w-3xl'}`}>
      {/* Slash Command / Prompt Template Popover */}
      {isPopoverOpen && (
        <div
          role="listbox"
          aria-label="Prompt templates"
          className="absolute right-0 bottom-full left-0 z-30 mb-2 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-lg dark:border-neutral-700 dark:bg-[#2A2A2A]"
        >
          <div className="flex items-center justify-between border-b border-neutral-100 px-3.5 py-2 text-xs text-neutral-500 dark:border-neutral-700/80 dark:text-neutral-400">
            <span>Quick templates</span>
            <button
              type="button"
              onClick={() => setShowTemplatesMenu(false)}
              aria-label="Close templates menu"
              className="rounded p-0.5 hover:text-neutral-800 dark:hover:text-neutral-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto p-1.5">
            {visibleTemplates.map((tpl, idx) => (
              <button
                key={tpl.id}
                type="button"
                role="option"
                aria-selected={idx === activeTemplateIdx}
                onClick={() => applyTemplate(tpl)}
                className={`flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                  idx === activeTemplateIdx
                    ? 'bg-neutral-100 dark:bg-neutral-700/80'
                    : 'hover:bg-neutral-50 dark:hover:bg-neutral-700/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-medium text-teal-700 dark:text-teal-400">
                      {tpl.command}
                    </span>
                    <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      {tpl.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-neutral-500 dark:text-neutral-400">
                    {tpl.description}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Composer Card */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            void processFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-3xl border transition-shadow ${
          isDragging
            ? 'border-teal-600 bg-teal-50/40 shadow-md dark:border-teal-400 dark:bg-teal-950/20'
            : 'border-neutral-200/90 bg-[#F4F4F4] shadow-xs focus-within:border-neutral-300 focus-within:bg-white focus-within:shadow-sm dark:border-neutral-700/80 dark:bg-[#2F2F2F] dark:focus-within:border-neutral-600 dark:focus-within:bg-[#303030]'
        }`}
      >
        {/* Attached photos / documents strip */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-4 pt-3.5">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="group relative flex items-center gap-2.5 rounded-xl border border-neutral-200 bg-white py-1.5 pr-2 pl-2 text-xs text-neutral-800 dark:border-neutral-700 dark:bg-[#212121] dark:text-neutral-200"
              >
                {att.kind === 'image' && att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="h-9 w-9 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                    <FileText className="h-4 w-4" />
                  </div>
                )}
                <div className="max-w-[140px]">
                  <p className="truncate font-medium">{att.name}</p>
                  <p className="font-mono text-[11px] text-neutral-500 tabular-nums dark:text-neutral-400">
                    {formatFileSize(att.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  aria-label={`Remove attachment ${att.name}`}
                  className="ml-1 rounded-full p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Validation feedback */}
        {uploadError && (
          <div
            role="alert"
            className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            <span>{uploadError}</span>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              aria-label="Dismiss attachment warning"
              className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Textarea */}
        <div className="px-4 pt-3.5 pb-1.5">
          <label htmlFor="chat-composer-input" className="sr-only">
            Message input
          </label>
          <textarea
            id="chat-composer-input"
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={activeModeConfig.placeholder}
            className="max-h-[200px] min-h-[28px] w-full resize-none bg-transparent text-[15px] leading-relaxed text-neutral-900 placeholder-neutral-500 focus:outline-none dark:text-neutral-100 dark:placeholder-neutral-400"
          />
        </div>

        {/* Bottom Minimalist Control Bar (strict single-row, right-pinned send) */}
        <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-2.5">
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
            {/* File / Photo Upload */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.md,.csv,.json"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void processFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach photo or document"
              title="Attach photo or document (PNG, JPG, PDF, MD, TXT, CSV)"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-200/80 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-300 dark:hover:bg-neutral-700 dark:hover:text-white"
            >
              <Paperclip className="h-[17px] w-[17px]" />
            </button>

            <button
              type="button"
              onClick={() => setShowTemplatesMenu((prev) => !prev)}
              aria-label="Browse prompt templates"
              aria-expanded={showTemplatesMenu}
              title="Quick templates (/)"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                showTemplatesMenu
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                  : 'text-neutral-600 hover:bg-neutral-200/80 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-700 dark:hover:text-white'
              }`}
            >
              <Slash className="h-4 w-4" />
            </button>

            <div className="mx-0.5 h-4 w-px shrink-0 bg-neutral-300/80 dark:bg-neutral-600" aria-hidden="true" />

            {/* Compact Tool Selector */}
            <div role="group" aria-label="Tool mode" className="flex shrink-0 items-center gap-0.5">
              {MODE_OPTIONS.map((mode) => {
                const Icon = mode.icon;
                const active = toolMode === mode.id;
                const shortLabel =
                  mode.id === 'doc'
                    ? 'Doc'
                    : mode.id === 'slides'
                      ? 'Slides'
                      : mode.id === 'visual'
                        ? 'Visual'
                        : 'Chat';
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onToolModeChange(mode.id)}
                    aria-pressed={active}
                    aria-label={mode.label}
                    title={mode.label}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                      active
                        ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                        : 'text-neutral-600 hover:bg-neutral-200/80 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-700 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">{shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Contextual inline option for Slides or Visual */}
            {toolMode === 'slides' && (
              <label className="ml-1 inline-flex shrink-0 items-center text-xs text-neutral-500 dark:text-neutral-400">
                <span className="sr-only">Slide count</span>
                <select
                  value={slideCount}
                  onChange={(e) => onSlideCountChange(Number(e.target.value))}
                  aria-label="Number of slides"
                  className="rounded-lg border border-neutral-300/80 bg-white px-2 py-1 text-xs font-medium text-neutral-700 focus:outline-none dark:border-neutral-600 dark:bg-[#212121] dark:text-neutral-200"
                >
                  <option value={5}>5 slides</option>
                  <option value={6}>6 slides</option>
                  <option value={8}>8 slides</option>
                </select>
              </label>
            )}

            {toolMode === 'visual' && (
              <label className="ml-1 inline-flex shrink-0 items-center text-xs text-neutral-500 dark:text-neutral-400">
                <span className="sr-only">Visual aspect ratio</span>
                <select
                  value={visualAspectRatio}
                  onChange={(e) => onVisualAspectRatioChange(e.target.value as '1:1' | '4:3' | '16:9')}
                  aria-label="Visual aspect ratio"
                  className="rounded-lg border border-neutral-300/80 bg-white px-2 py-1 text-xs font-medium text-neutral-700 focus:outline-none dark:border-neutral-600 dark:bg-[#212121] dark:text-neutral-200"
                >
                  <option value="4:3">4:3</option>
                  <option value="16:9">16:9</option>
                  <option value="1:1">1:1</option>
                </select>
              </label>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
              title={isListening ? 'Stop dictation' : 'Voice dictation'}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                isListening
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'text-neutral-600 hover:bg-neutral-200/80 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-700 dark:hover:text-white'
              }`}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            {isBusy ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generating"
                title="Stop generating"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-900 text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:bg-white dark:text-neutral-950"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubmit}
                disabled={!canSend}
                aria-label="Send message"
                title="Send message"
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                  canSend
                    ? 'bg-neutral-900 text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200'
                    : 'cursor-not-allowed bg-neutral-300 text-neutral-500 dark:bg-neutral-700 dark:text-neutral-500'
                }`}
              >
                <ArrowUp className="h-4 w-4 stroke-[2.25]" />
              </button>
            )}
          </div>
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] text-neutral-400 dark:text-neutral-500">
        Luma can make mistakes. Verify important details.
      </p>
    </div>
  );
}
