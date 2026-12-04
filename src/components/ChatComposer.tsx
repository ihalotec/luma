import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Code2,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Presentation,
  Slash,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  Attachment,
  ChatModelId,
  PromptTemplate,
  ReasoningMode,
  ResponseTone,
  ToolMode,
  WorkspaceSkill,
} from '../types/chat';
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
  model: ChatModelId;
  onModelChange: (model: ChatModelId) => void;
  reasoningMode: ReasoningMode;
  onReasoningModeChange: (mode: ReasoningMode) => void;
  responseTone: ResponseTone;
  onResponseToneChange: (tone: ResponseTone) => void;
  visualAspectRatio: '1:1' | '4:3' | '16:9';
  onVisualAspectRatioChange: (ratio: '1:1' | '4:3' | '16:9') => void;
  slideCount: number;
  onSlideCountChange: (count: number) => void;
  attachments: Attachment[];
  onAddAttachments: (next: Attachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  skills?: WorkspaceSkill[];
  onToggleSkill?: (skillId: string) => void;
  onOpenSkills?: () => void;
  isBusy: boolean;
  onSubmit: () => void;
  onStop: () => void;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  fileInputRefExternal?: React.RefObject<HTMLInputElement | null>;
  centered?: boolean;
}

const MODE_OPTIONS: Array<{
  id: ToolMode;
  label: string;
  shortLabel: string;
  placeholder: string;
  icon: typeof MessageSquare;
}> = [
  {
    id: 'chat',
    label: 'Chat',
    shortLabel: 'Chat',
    placeholder: 'Message Luma, paste a screenshot, drop a file, or type /...',
    icon: MessageSquare,
  },
  {
    id: 'visual',
    label: 'Create Image',
    shortLabel: 'Image',
    placeholder: 'Describe an image, illustration, diagram, or poster to create...',
    icon: ImageIcon,
  },
  {
    id: 'slides',
    label: 'Design PPT',
    shortLabel: 'PPT',
    placeholder: 'Describe your presentation topic, audience, or paste notes...',
    icon: Presentation,
  },
  {
    id: 'html',
    label: 'Build HTML',
    shortLabel: 'HTML',
    placeholder: 'Describe an interactive webpage, landing section, or tool to build...',
    icon: Code2,
  },
  {
    id: 'doc',
    label: 'Write Doc',
    shortLabel: 'Doc',
    placeholder: 'Describe the brief, memo, report, or guide you want to draft...',
    icon: FileText,
  },
];

const MODEL_OPTIONS: Array<{
  id: ChatModelId;
  shortLabel: string;
  title: string;
  desc: string;
}> = [
  {
    id: 'luna',
    shortLabel: 'luna',
    title: 'luna',
    desc: 'Luna gateway via LLM_API_KEY',
  },
  {
    id: 'gemini',
    shortLabel: 'Gemini',
    title: 'Gemini',
    desc: 'gemini-4-hydrogen via GEMINI_API_KEY',
  },
];

const PLUS_TOOL_OPTIONS = MODE_OPTIONS.filter((m) => m.id !== 'chat');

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

export async function filesToAttachments(
  fileList: FileList | File[],
  existingCount: number
): Promise<{ accepted: Attachment[]; error: string | null }> {
  const files = Array.from(fileList);
  const accepted: Attachment[] = [];
  let error: string | null = null;
  let currentCount = existingCount;

  for (const file of files) {
    const check = validateFileForAttachment(file, currentCount);
    if (!check.valid) {
      error = check.error ?? 'Unable to attach file.';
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

  return { accepted, error };
}

export function ChatComposer({
  value,
  onChange,
  model,
  onModelChange,
  toolMode,
  onToolModeChange,
  reasoningMode,
  onReasoningModeChange,
  responseTone,
  onResponseToneChange,
  visualAspectRatio,
  onVisualAspectRatioChange,
  slideCount,
  onSlideCountChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  skills = [],
  onToggleSkill,
  onOpenSkills,
  isBusy,
  onSubmit,
  onStop,
  inputRef,
  fileInputRefExternal,
  centered = false,
}: ChatComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = inputRef ?? internalRef;
  const internalFileRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = fileInputRefExternal ?? internalFileRef;
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [showTemplatesMenu, setShowTemplatesMenu] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [activeTemplateIdx, setActiveTemplateIdx] = useState(0);

  const activeSkills = useMemo(() => skills.filter((s) => s.enabled), [skills]);
  const slashMatches = useMemo(() => matchPromptTemplates(value), [value]);
  const visibleTemplates = showTemplatesMenu ? PROMPT_TEMPLATES : slashMatches;
  const isPopoverOpen = visibleTemplates.length > 0;

  useEffect(() => {
    setActiveTemplateIdx(0);
  }, [value, showTemplatesMenu]);

  // Close model or plus menu on outside click or Escape
  useEffect(() => {
    if (!modelMenuOpen && !plusMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (modelMenuOpen && modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
      if (plusMenuOpen && plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)) {
        setPlusMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelMenuOpen(false);
        setPlusMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modelMenuOpen, plusMenuOpen]);

  // Auto-resize textarea cleanly up to 200px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value, textareaRef]);

  const activeModeConfig = MODE_OPTIONS.find((m) => m.id === toolMode) ?? MODE_OPTIONS[0];
  void reasoningMode;
  void onReasoningModeChange;

  const processFiles = useCallback(
    async (fileList: FileList | File[]) => {
      setUploadError(null);
      const { accepted, error } = await filesToAttachments(fileList, attachments.length);
      if (error) setUploadError(error);
      if (accepted.length > 0) {
        onAddAttachments(accepted);
      }
    },
    [attachments.length, onAddAttachments]
  );

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void processFiles(imageFiles);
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
    <div className="relative mx-auto w-full max-w-[740px]">
      {/* Slash Command / Prompt Template Popover */}
      {isPopoverOpen && (
        <div
          role="listbox"
          aria-label="Prompt templates"
          className={`absolute right-0 left-0 z-30 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-xl dark:border-neutral-700 dark:bg-[#2A2A2A] ${
            centered ? 'top-full mt-2' : 'bottom-full mb-2'
          }`}
        >
          <div className="flex items-center justify-between border-b border-neutral-100 px-3.5 py-2 text-xs text-neutral-500 dark:border-neutral-700/80 dark:text-neutral-400">
            <span className="font-medium">Quick templates</span>
            <div className="flex items-center gap-2">
              <span className="hidden font-mono text-[10px] text-neutral-400 sm:inline">
                ↑↓ navigate · ↵ select · esc
              </span>
              <button
                type="button"
                onClick={() => setShowTemplatesMenu(false)}
                aria-label="Close templates menu"
                className="rounded p-0.5 hover:text-neutral-800 dark:hover:text-neutral-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto p-1.5">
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

      {/* Main Composer Card — elevated ChatGPT-style pill surface */}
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
        className={`rounded-[26px] border transition-all duration-150 ${
          isDragging
            ? 'border-teal-600 bg-teal-50/40 shadow-md dark:border-teal-400 dark:bg-teal-950/20'
            : 'border-neutral-200/90 bg-white shadow-[0_2px_14px_rgba(0,0,0,0.05)] focus-within:border-neutral-300 focus-within:shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:border-neutral-700/90 dark:bg-[#2F2F2F] dark:shadow-[0_2px_16px_rgba(0,0,0,0.28)] dark:focus-within:border-neutral-600'
        }`}
      >
        {/* Attached photos / documents strip */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-4 pt-3.5">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="group relative flex items-center gap-2.5 rounded-xl border border-neutral-200 bg-neutral-50 py-1.5 pr-2 pl-2 text-xs text-neutral-800 dark:border-neutral-700 dark:bg-[#212121] dark:text-neutral-200"
              >
                {att.kind === 'image' && att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="h-9 w-9 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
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
                  className="ml-1 rounded-full p-1 text-neutral-400 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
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

        {/* Active Tool / Plugin & Skills Removable Chips (AI Studio-style right inside the chat box) */}
        {(toolMode !== 'chat' || activeSkills.length > 0) && (
          <div
            aria-label="Active tools and skills"
            className={`flex flex-wrap items-center gap-1.5 px-3.5 ${
              attachments.length > 0 ? 'pt-2.5' : 'pt-3'
            }`}
          >
            {toolMode !== 'chat' && (
              <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-teal-700/25 bg-teal-50/90 py-1 pr-1.5 pl-2.5 text-xs font-medium text-teal-800 dark:border-teal-400/25 dark:bg-teal-950/45 dark:text-teal-300">
                <activeModeConfig.icon className="h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-nowrap">{activeModeConfig.label}</span>
                {toolMode === 'slides' && (
                  <select
                    value={slideCount}
                    onChange={(e) => onSlideCountChange(Number(e.target.value))}
                    aria-label="Number of slides"
                    className="rounded-md bg-white/80 px-1.5 py-0.5 text-[11px] font-medium text-teal-900 focus:outline-none dark:bg-teal-950/80 dark:text-teal-200"
                  >
                    <option value={5}>5 slides</option>
                    <option value={6}>6 slides</option>
                    <option value={8}>8 slides</option>
                  </select>
                )}
                {toolMode === 'visual' && (
                  <select
                    value={visualAspectRatio}
                    onChange={(e) =>
                      onVisualAspectRatioChange(e.target.value as '1:1' | '4:3' | '16:9')
                    }
                    aria-label="Image aspect ratio"
                    className="rounded-md bg-white/80 px-1.5 py-0.5 text-[11px] font-medium text-teal-900 focus:outline-none dark:bg-teal-950/80 dark:text-teal-200"
                  >
                    <option value="4:3">4:3</option>
                    <option value="16:9">16:9</option>
                    <option value="1:1">1:1</option>
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => onToolModeChange('chat')}
                  aria-label={`Remove ${activeModeConfig.label}`}
                  title={`Remove ${activeModeConfig.label}`}
                  className="ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-teal-700 transition-colors hover:bg-teal-700/15 hover:text-teal-950 focus-visible:outline-2 focus-visible:outline-teal-700 dark:text-teal-300 dark:hover:bg-teal-400/20 dark:hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {activeSkills.map((skill) => (
              <div
                key={skill.id}
                className="inline-flex max-w-[220px] items-center gap-1 rounded-full border border-neutral-200/90 bg-neutral-50/90 py-1 pr-1.5 pl-2.5 text-xs font-medium text-neutral-700 dark:border-neutral-700 dark:bg-[#232323] dark:text-neutral-200"
              >
                {onOpenSkills ? (
                  <button
                    type="button"
                    onClick={onOpenSkills}
                    title={`${skill.name} — click to open Skills`}
                    className="inline-flex min-w-0 items-center gap-1.5 text-left transition-colors hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-teal-700 dark:hover:text-white"
                  >
                    <Sparkles className="h-3 w-3 shrink-0 text-teal-700 dark:text-teal-400" />
                    <span className="truncate">{skill.name}</span>
                  </button>
                ) : (
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Sparkles className="h-3 w-3 shrink-0 text-teal-700 dark:text-teal-400" />
                    <span className="truncate">{skill.name}</span>
                  </span>
                )}
                {onToggleSkill && (
                  <button
                    type="button"
                    onClick={() => onToggleSkill(skill.id)}
                    aria-label={`Remove skill ${skill.name}`}
                    title={`Remove ${skill.name}`}
                    className="ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-neutral-200/80 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Textarea */}
        <div
          className={`px-4 pb-1.5 ${
            attachments.length > 0 || toolMode !== 'chat' || activeSkills.length > 0
              ? 'pt-2.5'
              : 'pt-3.5'
          }`}
        >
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
            onPaste={handlePaste}
            placeholder={activeModeConfig.placeholder}
            className="max-h-[200px] min-h-[28px] w-full resize-none bg-transparent text-[15px] leading-relaxed text-neutral-900 placeholder-neutral-400 focus:outline-none dark:text-neutral-100 dark:placeholder-neutral-400"
          />
        </div>

        {/* Bottom Minimalist Control Bar (ChatGPT-style + tools menu on left, luna + mic + send on right) */}
        <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-2.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif,.txt,.md,.csv,.json"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void processFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />

            {/* ChatGPT-style + Button & Tools Popover */}
            <div ref={plusMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setPlusMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={plusMenuOpen}
                aria-label="Add files and tools"
                title="Add files & tools"
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                  plusMenuOpen
                    ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-700 dark:hover:text-white'
                }`}
              >
                <Plus className="h-[18px] w-[18px]" />
              </button>

              {plusMenuOpen && (
                <div
                  role="menu"
                  aria-label="Attachments and creation tools"
                  className={`absolute left-0 z-40 w-56 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white p-1.5 shadow-xl dark:border-neutral-700 dark:bg-[#2A2A2A] ${
                    centered ? 'top-full mt-2' : 'bottom-full mb-2'
                  }`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-700/70"
                  >
                    <Paperclip className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
                    <span>Add photos &amp; files</span>
                  </button>

                  <div className="my-1.5 h-px bg-neutral-100 dark:bg-neutral-700" />

                  <p className="px-2.5 pt-0.5 pb-1 text-[11px] font-medium text-neutral-400">
                    Tools
                  </p>
                  {PLUS_TOOL_OPTIONS.map((mode) => {
                    const Icon = mode.icon;
                    const active = toolMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          onToolModeChange(active ? 'chat' : mode.id);
                          setPlusMenuOpen(false);
                          textareaRef.current?.focus();
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-700/70"
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active
                                ? 'text-teal-700 dark:text-teal-400'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          />
                          <span>{mode.label}</span>
                        </span>
                        {active && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                        )}
                      </button>
                    );
                  })}

                  <div className="my-1.5 h-px bg-neutral-100 dark:bg-neutral-700" />

                  <div className="flex items-center justify-between px-2.5 pt-0.5 pb-1">
                    <p className="text-[11px] font-medium text-neutral-400">
                      Skills {activeSkills.length > 0 ? `(${activeSkills.length})` : ''}
                    </p>
                    {onOpenSkills && (
                      <button
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          onOpenSkills();
                        }}
                        className="text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
                      >
                        Manage
                      </button>
                    )}
                  </div>
                  <div className="max-h-44 overflow-y-auto">
                    {skills.map((skill) => (
                      <button
                        key={skill.id}
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={skill.enabled}
                        onClick={() => {
                          onToggleSkill?.(skill.id);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-700/70"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Sparkles
                            className={`h-3.5 w-3.5 shrink-0 ${
                              skill.enabled
                                ? 'text-teal-700 dark:text-teal-400'
                                : 'text-neutral-400'
                            }`}
                          />
                          <span className="truncate">{skill.name}</span>
                        </span>
                        {skill.enabled && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                        )}
                      </button>
                    ))}
                  </div>
                  {onOpenSkills && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        onOpenSkills();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700/70 dark:hover:text-white"
                    >
                      <span>Manage skills library...</span>
                      <span className="font-mono text-[10px] text-neutral-400">
                        {skills.length}
                      </span>
                    </button>
                  )}

                  <div className="my-1.5 h-px bg-neutral-100 dark:bg-neutral-700" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setShowTemplatesMenu(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-700/70"
                  >
                    <span className="flex items-center gap-2.5">
                      <Slash className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
                      <span>Quick templates</span>
                    </span>
                    <kbd className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                      /
                    </kbd>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right side: Chatbox Model Picker + Mic + Send */}
          <div className="flex shrink-0 items-center gap-1">
            {(() => {
              const selectedModel = MODEL_OPTIONS.find((m) => m.id === model) ?? MODEL_OPTIONS[0];
              return (
                <div ref={modelMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setModelMenuOpen((prev) => !prev)}
                    aria-haspopup="menu"
                    aria-expanded={modelMenuOpen}
                    aria-label={`Model ${selectedModel.title} and writing style`}
                    title="Model & writing style"
                    className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-300 dark:hover:bg-neutral-700 dark:hover:text-white"
                  >
                    <span>{selectedModel.shortLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />
                  </button>

                  {modelMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Model and writing style"
                      className={`absolute right-0 z-40 w-68 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white p-1.5 shadow-xl dark:border-neutral-700 dark:bg-[#2A2A2A] ${
                        centered ? 'top-full mt-2' : 'bottom-full mb-2'
                      }`}
                    >
                      <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-neutral-400">
                        Model
                      </p>
                      <div className="space-y-0.5">
                        {MODEL_OPTIONS.map((option) => {
                          const isSelected = option.id === selectedModel.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isSelected}
                              onClick={() => {
                                onModelChange(option.id);
                                setModelMenuOpen(false);
                              }}
                              className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                                isSelected
                                  ? 'bg-neutral-100 dark:bg-neutral-800/80'
                                  : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="font-mono text-xs font-medium text-neutral-900 dark:text-neutral-100">
                                  {option.title}
                                </p>
                                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                  {option.desc}
                                </p>
                              </div>
                              {isSelected && (
                                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="my-1.5 h-px bg-neutral-100 dark:bg-neutral-700" />

                      <p className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium text-neutral-400">
                        Writing style
                      </p>
                      <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                        {(['concise', 'balanced', 'detailed'] as ResponseTone[]).map((tone) => {
                          const active = responseTone === tone;
                          return (
                            <button
                              key={tone}
                              type="button"
                              onClick={() => {
                                onResponseToneChange(tone);
                                setModelMenuOpen(false);
                              }}
                              className={`rounded-lg py-1.5 text-xs font-medium capitalize transition-colors ${
                                active
                                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                  : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-700'
                              }`}
                            >
                              {tone}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
              title={isListening ? 'Stop dictation' : 'Voice dictation'}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                isListening
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700 dark:hover:text-white'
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
                title="Send message (Enter)"
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                  canSend
                    ? 'bg-neutral-900 text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200'
                    : 'cursor-not-allowed bg-neutral-200 text-neutral-400 dark:bg-neutral-700 dark:text-neutral-500'
                }`}
              >
                <ArrowUp className="h-4 w-4 stroke-[2.25]" />
              </button>
            )}
          </div>
        </div>
      </div>

      <p className="mt-2.5 text-center text-[11px] text-neutral-400 dark:text-neutral-500">
        Luma can make mistakes. Verify important details.
      </p>
    </div>
  );
}
