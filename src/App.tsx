import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  EyeOff,
  FileText,
  Image as ImageIcon,
  PanelLeftOpen,
  Paperclip,
  Plus,
  Presentation,
  Upload,
} from 'lucide-react';
import type {
  Attachment,
  ChatMessage,
  ChatThread,
  DocumentArtifact,
  ReasoningMode,
  ResponseTone,
  StudioArtifact,
  ToolMode,
  UserSettings,
  VisualArtifact,
} from './types/chat';
import { generateThreadTitle } from './utils/chatLogic';
import { createSeedThreads } from './utils/seedData';
import {
  generateDocumentTool,
  generateSlidesTool,
  generateVisualTool,
  streamChatCompletion,
} from './services/api';
import { Sidebar } from './components/Sidebar';
import { ChatComposer, filesToAttachments } from './components/ChatComposer';
import { MessageList } from './components/MessageList';
import { StudioPanel } from './components/StudioPanel';
import { SettingsModal } from './components/SettingsModal';
import { LumaMark } from './components/LumaMark';

const STORAGE_THREADS_KEY = 'luma_workspace_threads_v1';
const STORAGE_SETTINGS_KEY = 'luma_workspace_settings_v1';
const STORAGE_STUDIO_WIDTH_KEY = 'luma_studio_width_v1';

const DEFAULT_STUDIO_WIDTH = 52;
const MIN_STUDIO_WIDTH = 34;
const MAX_STUDIO_WIDTH = 68;

const DEFAULT_SETTINGS: UserSettings = {
  theme: 'light',
  reasoningMode: 'fast',
  responseTone: 'balanced',
  customInstructions: '',
};

function loadInitialThreads(): ChatThread[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_THREADS_KEY);
    if (!raw) return createSeedThreads();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Ignore corrupt storage
  }
  return createSeedThreads();
}

function loadInitialSettings(): UserSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInitialStudioWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(STORAGE_STUDIO_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_STUDIO_WIDTH && raw <= MAX_STUDIO_WIDTH) {
      return raw;
    }
  } catch {
    // Ignore
  }
  return DEFAULT_STUDIO_WIDTH;
}

const STARTER_ACTIONS: Array<{
  title: string;
  subtitle: string;
  toolMode: ToolMode;
  prompt: string;
  opensFilePicker?: boolean;
  icon: typeof FileText;
}> = [
  {
    title: 'Analyze photo or doc',
    subtitle: 'Summarize PDFs, receipts, notes, or screenshots',
    toolMode: 'chat',
    prompt: 'Summarize the key points and action items from the attached file.',
    opensFilePicker: true,
    icon: Paperclip,
  },
  {
    title: 'Write a document',
    subtitle: 'Draft an editable brief, memo, or report (.docx)',
    toolMode: 'doc',
    prompt: 'Write a concise project brief for launching a neighborhood coffee roastery subscription.',
    icon: FileText,
  },
  {
    title: 'Design a slide deck',
    subtitle: 'Build slides with live preview and .pptx export',
    toolMode: 'slides',
    prompt: 'Design a 6-slide presentation on practical habits for deep focus in remote teams.',
    icon: Presentation,
  },
  {
    title: 'Create a visual',
    subtitle: 'Generate a clean illustration or diagram (.svg / .png)',
    toolMode: 'visual',
    prompt: 'Create a minimalist geometric illustration of a quiet coastal lighthouse at dawn.',
    icon: ImageIcon,
  },
];

export default function App() {
  const [threads, setThreads] = useState<ChatThread[]>(loadInitialThreads);
  const [settings, setSettings] = useState<UserSettings>(loadInitialSettings);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [temporaryMessages, setTemporaryMessages] = useState<ChatMessage[]>([]);
  const [isTemporaryMode, setIsTemporaryMode] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);

  const [composerValue, setComposerValue] = useState('');
  const [toolMode, setToolMode] = useState<ToolMode>('chat');
  const [visualAspectRatio, setVisualAspectRatio] = useState<'1:1' | '4:3' | '16:9'>('4:3');
  const [slideCount, setSlideCount] = useState<number>(6);
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [studioWidthPercent, setStudioWidthPercent] = useState<number>(loadInitialStudioWidth);
  const [isResizingStudio, setIsResizingStudio] = useState(false);

  const [isBusy, setIsBusy] = useState(false);
  const [isRefiningStudio, setIsRefiningStudio] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [isWindowDraggingFile, setIsWindowDraggingFile] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Close mode dropdown on outside click or Escape
  useEffect(() => {
    if (!modeMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModeMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modeMenuOpen]);

  // Persist threads (strip large base64 data to avoid exceeding localStorage quota)
  useEffect(() => {
    try {
      const compact = threads.map((t) => ({
        ...t,
        messages: t.messages.map((m) => ({
          ...m,
          attachments: m.attachments?.map((a) => ({
            ...a,
            base64Data: a.base64Data && a.base64Data.length > 250_000 ? undefined : a.base64Data,
            previewUrl: a.previewUrl && a.previewUrl.length > 250_000 ? undefined : a.previewUrl,
          })),
        })),
      }));
      window.localStorage.setItem(STORAGE_THREADS_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota exceeded
    }
  }, [threads]);

  // Auto-close sidebar drawer when viewport narrows to mobile
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setSidebarOpen(false);
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Auto-collapse sidebar to mini icon rail when Studio opens so Chat and Studio share space cleanly
  useEffect(() => {
    if (activeArtifactId) {
      setSidebarOpen(false);
    }
  }, [activeArtifactId]);

  // Persist settings & studio width
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage error
    }
  }, [settings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_STUDIO_WIDTH_KEY, String(Math.round(studioWidthPercent)));
    } catch {
      // Ignore storage error
    }
  }, [studioWidthPercent]);

  const activeThread = useMemo(
    () => (isTemporaryMode ? null : threads.find((t) => t.id === activeThreadId) ?? null),
    [threads, activeThreadId, isTemporaryMode]
  );

  const currentMessages = isTemporaryMode ? temporaryMessages : activeThread?.messages ?? [];

  // Resolve the currently selected Studio Artifact from the active thread's messages
  const activeArtifact: StudioArtifact | null = useMemo(() => {
    if (!activeArtifactId) return null;
    for (let i = currentMessages.length - 1; i >= 0; i -= 1) {
      if (currentMessages[i].artifact?.id === activeArtifactId) {
        return currentMessages[i].artifact ?? null;
      }
    }
    return null;
  }, [activeArtifactId, currentMessages]);

  // Drag-to-resize Studio panel
  const handleStartStudioResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsResizingStudio(true);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPercent = ((rect.right - moveEvent.clientX) / rect.width) * 100;
      const clamped = Math.min(MAX_STUDIO_WIDTH, Math.max(MIN_STUDIO_WIDTH, rawPercent));
      setStudioWidthPercent(clamped);
    };

    const onPointerUp = () => {
      setIsResizingStudio(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }, []);

  const handleResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setStudioWidthPercent((w) => Math.min(MAX_STUDIO_WIDTH, w + 3));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setStudioWidthPercent((w) => Math.max(MIN_STUDIO_WIDTH, w - 3));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setStudioWidthPercent(DEFAULT_STUDIO_WIDTH);
    }
  };

  // Auto-scroll smoothly when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentMessages.length, isBusy]);

  const handleMessagesScroll = () => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 180);
  };

  const handleNewChat = useCallback((nextToolMode: ToolMode = 'chat') => {
    abortRef.current?.abort();
    setIsBusy(false);
    setActiveThreadId(null);
    setTemporaryMessages([]);
    setIsTemporaryMode(false);
    setActiveArtifactId(null);
    setToolMode(nextToolMode);
    setAttachments([]);
    setComposerValue('');
    window.setTimeout(() => composerInputRef.current?.focus(), 40);
  }, []);

  // Global keyboard shortcuts: Cmd/Ctrl + K (New Chat), Cmd/Ctrl + B (Toggle Sidebar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleNewChat('chat');
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewChat]);

  const updateMessagesForSession = useCallback(
    (
      sessionThreadId: string | null,
      temporary: boolean,
      updater: (prev: ChatMessage[]) => ChatMessage[]
    ) => {
      if (temporary) {
        setTemporaryMessages((prev) => updater(prev));
        return;
      }
      if (!sessionThreadId) return;
      setThreads((prev) =>
        prev.map((t) =>
          t.id === sessionThreadId
            ? { ...t, messages: updater(t.messages), updatedAt: Date.now() }
            : t
        )
      );
    },
    []
  );

  const runAssistantTurn = useCallback(
    async ({
      sessionThreadId,
      temporary,
      history,
      promptText,
      promptAttachments,
      mode,
      assistantMsgId,
    }: {
      sessionThreadId: string | null;
      temporary: boolean;
      history: ChatMessage[];
      promptText: string;
      promptAttachments: Attachment[];
      mode: ToolMode;
      assistantMsgId: string;
    }) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setIsBusy(true);

      try {
        if (mode === 'doc') {
          const { summary, artifact } = await generateDocumentTool({
            prompt: promptText,
            attachments: promptAttachments,
            signal: controller.signal,
          });
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId ? { ...m, content: summary, artifact, error: undefined } : m
            )
          );
          setActiveArtifactId(artifact.id);
        } else if (mode === 'slides') {
          const { summary, artifact } = await generateSlidesTool({
            prompt: promptText,
            slideCount,
            attachments: promptAttachments,
            signal: controller.signal,
          });
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId ? { ...m, content: summary, artifact, error: undefined } : m
            )
          );
          setActiveArtifactId(artifact.id);
        } else if (mode === 'visual') {
          const { summary, artifact } = await generateVisualTool({
            prompt: promptText,
            aspectRatio: visualAspectRatio,
            signal: controller.signal,
          });
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId ? { ...m, content: summary, artifact, error: undefined } : m
            )
          );
          setActiveArtifactId(artifact.id);
        } else {
          await streamChatCompletion({
            messages: history,
            reasoningMode: settings.reasoningMode,
            responseTone: settings.responseTone,
            customInstructions: settings.customInstructions,
            signal: controller.signal,
            onDelta: (chunk) => {
              updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
                msgs.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, content: m.content + chunk, error: undefined }
                    : m
                )
              );
            },
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          // User stopped generation cleanly
        } else {
          const message = err instanceof Error ? err.message : 'Something went wrong.';
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) => (m.id === assistantMsgId ? { ...m, error: message } : m))
          );
        }
      } finally {
        setIsBusy(false);
        abortRef.current = null;
      }
    },
    [
      settings.customInstructions,
      settings.reasoningMode,
      settings.responseTone,
      slideCount,
      updateMessagesForSession,
      visualAspectRatio,
    ]
  );

  const handleSubmit = async () => {
    const trimmed = composerValue.trim();
    if (isBusy || (!trimmed && attachments.length === 0)) return;

    const now = Date.now();
    const userMsg: ChatMessage = {
      id: `msg-u-${now}`,
      role: 'user',
      content: trimmed,
      createdAt: now,
      toolMode,
      attachments: attachments.length > 0 ? attachments : undefined,
    };
    const assistantMsg: ChatMessage = {
      id: `msg-a-${now + 1}`,
      role: 'assistant',
      content: '',
      createdAt: now + 1,
      toolMode,
    };

    const nextHistory = [...currentMessages, userMsg];
    let targetThreadId = activeThreadId;

    if (isTemporaryMode) {
      setTemporaryMessages([...nextHistory, assistantMsg]);
    } else if (!targetThreadId) {
      const newThreadId = `thread-${now}`;
      const newThread: ChatThread = {
        id: newThreadId,
        title: generateThreadTitle(trimmed, attachments, toolMode),
        createdAt: now,
        updatedAt: now,
        pinned: false,
        messages: [userMsg, assistantMsg],
      };
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(newThreadId);
      targetThreadId = newThreadId;
    } else {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? { ...t, messages: [...t.messages, userMsg, assistantMsg], updatedAt: now }
            : t
        )
      );
    }

    const submittedAttachments = attachments;
    const submittedMode = toolMode;
    setComposerValue('');
    setAttachments([]);

    await runAssistantTurn({
      sessionThreadId: targetThreadId,
      temporary: isTemporaryMode,
      history: nextHistory,
      promptText: trimmed || 'Analyze the attached file(s).',
      promptAttachments: submittedAttachments,
      mode: submittedMode,
      assistantMsgId: assistantMsg.id,
    });
  };

  const handleRegenerate = async (assistantMessageId: string) => {
    if (isBusy) return;
    const msgIdx = currentMessages.findIndex((m) => m.id === assistantMessageId);
    if (msgIdx <= 0) return;

    const historyUpToUser = currentMessages.slice(0, msgIdx);
    const lastUserMsg = [...historyUpToUser].reverse().find((m) => m.role === 'user');
    if (!lastUserMsg) return;

    updateMessagesForSession(activeThreadId, isTemporaryMode, (msgs) =>
      msgs.map((m) =>
        m.id === assistantMessageId ? { ...m, content: '', error: undefined } : m
      )
    );

    await runAssistantTurn({
      sessionThreadId: activeThreadId,
      temporary: isTemporaryMode,
      history: historyUpToUser,
      promptText: lastUserMsg.content,
      promptAttachments: lastUserMsg.attachments ?? [],
      mode: lastUserMsg.toolMode ?? 'chat',
      assistantMsgId: assistantMessageId,
    });
  };

  const handleEditUserMessage = async (messageId: string, nextContent: string) => {
    if (isBusy) return;
    const idx = currentMessages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;

    const editedUser: ChatMessage = {
      ...currentMessages[idx],
      content: nextContent,
    };
    const nextAssistant: ChatMessage = {
      id: `msg-a-${Date.now()}`,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      toolMode: editedUser.toolMode ?? 'chat',
    };

    const truncated = [...currentMessages.slice(0, idx), editedUser];
    updateMessagesForSession(activeThreadId, isTemporaryMode, () => [
      ...truncated,
      nextAssistant,
    ]);

    await runAssistantTurn({
      sessionThreadId: activeThreadId,
      temporary: isTemporaryMode,
      history: truncated,
      promptText: nextContent,
      promptAttachments: editedUser.attachments ?? [],
      mode: editedUser.toolMode ?? 'chat',
      assistantMsgId: nextAssistant.id,
    });
  };

  const handleUpdateArtifact = (updated: StudioArtifact) => {
    updateMessagesForSession(activeThreadId, isTemporaryMode, (msgs) =>
      msgs.map((m) => (m.artifact?.id === updated.id ? { ...m, artifact: updated } : m))
    );
  };

  const handleRefineDocument = async (doc: DocumentArtifact, instruction: string) => {
    setIsRefiningStudio(true);
    try {
      const { artifact } = await generateDocumentTool({
        prompt: doc.title,
        existingContent: doc.content,
        refinementInstruction: instruction,
      });
      handleUpdateArtifact({ ...artifact, id: doc.id });
      notify('Document refined');
    } catch {
      notify('Could not refine document');
    } finally {
      setIsRefiningStudio(false);
    }
  };

  const handleIterateVisual = async (
    visual: VisualArtifact,
    nextPrompt: string,
    nextStyle?: string
  ) => {
    setIsRefiningStudio(true);
    try {
      const { artifact } = await generateVisualTool({
        prompt: nextPrompt,
        style: nextStyle || visual.style,
        aspectRatio: visual.aspectRatio,
      });
      handleUpdateArtifact({ ...artifact, id: visual.id });
      notify('Visual updated');
    } catch {
      notify('Could not regenerate visual');
    } finally {
      setIsRefiningStudio(false);
    }
  };

  const handleSelectThread = (threadId: string) => {
    abortRef.current?.abort();
    setIsBusy(false);
    setIsTemporaryMode(false);
    setActiveThreadId(threadId);

    const chosen = threads.find((t) => t.id === threadId);
    const lastArt = chosen
      ? [...chosen.messages].reverse().find((m) => Boolean(m.artifact))?.artifact
      : undefined;
    setActiveArtifactId(lastArt?.id ?? null);
  };

  const handleDeleteThread = (threadId: string) => {
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (activeThreadId === threadId) {
      setActiveThreadId(null);
      setActiveArtifactId(null);
    }
    notify('Conversation deleted');
  };

  const handleExportAllData = () => {
    const blob = new Blob([JSON.stringify({ threads, settings }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'luma-workspace-export.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Exported workspace JSON');
  };

  const handleWindowDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsWindowDraggingFile(false);
    if (!e.dataTransfer.files?.length) return;
    const { accepted, error } = await filesToAttachments(e.dataTransfer.files, attachments.length);
    if (error) {
      notify(error);
    }
    if (accepted.length > 0) {
      setAttachments((prev) => [...prev, ...accepted]);
      notify(`Attached ${accepted.length} file${accepted.length > 1 ? 's' : ''}`);
      composerInputRef.current?.focus();
    }
  };

  const isEmptyState = currentMessages.length === 0;

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsWindowDraggingFile(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsWindowDraggingFile(false);
        }
      }}
      onDrop={(e) => void handleWindowDrop(e)}
      className={`relative flex h-dvh w-full overflow-hidden bg-white text-neutral-900 dark:bg-[#212121] dark:text-[#ECECEC] ${
        isResizingStudio ? 'select-none cursor-col-resize' : ''
      }`}
    >
      {/* Left Collapsible Sidebar + Desktop Mini Icon Rail */}
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={() => {
          if (window.innerWidth < 768) setSidebarOpen(false);
        }}
        onCollapseDesktop={() => setSidebarOpen(false)}
        onExpandDesktop={() => setSidebarOpen(true)}
        threads={threads}
        activeThreadId={activeThreadId}
        activeToolMode={toolMode}
        theme={settings.theme}
        onSelectThread={handleSelectThread}
        onNewChat={handleNewChat}
        onSelectTool={(mode) => {
          setToolMode(mode);
          window.setTimeout(() => composerInputRef.current?.focus(), 40);
        }}
        onTogglePin={(id) => {
          setThreads((prev) =>
            prev.map((t) => {
              if (t.id !== id) return t;
              const nextPinned = !t.pinned;
              notify(nextPinned ? 'Chat pinned' : 'Chat unpinned');
              return { ...t, pinned: nextPinned };
            })
          );
        }}
        onRenameThread={(id, nextTitle) => {
          setThreads((prev) =>
            prev.map((t) => (t.id === id ? { ...t, title: nextTitle } : t))
          );
          notify('Chat renamed');
        }}
        onDeleteThread={handleDeleteThread}
        onToggleTheme={() =>
          setSettings((prev) => ({
            ...prev,
            theme: prev.theme === 'dark' ? 'light' : 'dark',
          }))
        }
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main Content Area (Chat + Optional Resizable Studio Canvas) */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimalist Top Bar — no Studio icon button; opening Studio is via artifact clicks */}
        <header className="no-print flex h-14 shrink-0 items-center justify-between gap-4 border-b border-neutral-200/70 px-3 sm:px-5 dark:border-neutral-800/80">
          <div className="flex min-w-0 items-center gap-2">
            {/* Mobile-only sidebar trigger (desktop uses mini icon rail when collapsed) */}
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open sidebar"
                title="Open sidebar"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 md:hidden dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <PanelLeftOpen className="h-[18px] w-[18px]" />
              </button>
            )}

            {/* Refined ChatGPT-style Model/Speed Popover */}
            <div ref={modeMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setModeMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={modeMenuOpen}
                aria-label={`Luma mode, currently ${settings.reasoningMode}`}
                className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-semibold tracking-tight whitespace-nowrap text-neutral-900 transition-colors hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                <span>Luma</span>
                <span className="font-normal text-neutral-400 dark:text-neutral-500">·</span>
                <span className="text-xs font-medium text-neutral-500 capitalize dark:text-neutral-400">
                  {settings.reasoningMode}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />
              </button>

              {modeMenuOpen && (
                <div
                  role="menu"
                  aria-label="Response preferences"
                  className="absolute top-full left-0 z-40 mt-1.5 w-64 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white p-1.5 shadow-xl dark:border-neutral-700 dark:bg-[#2A2A2A]"
                >
                  <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-neutral-400">
                    Response speed
                  </p>
                  {(
                    [
                      {
                        id: 'fast' as ReasoningMode,
                        title: 'Fast',
                        desc: 'Instant answers for everyday chat',
                      },
                      {
                        id: 'deep' as ReasoningMode,
                        title: 'Deep',
                        desc: 'Careful reasoning for complex docs & plans',
                      },
                    ]
                  ).map((opt) => {
                    const active = settings.reasoningMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setSettings((prev) => ({ ...prev, reasoningMode: opt.id }));
                          setModeMenuOpen(false);
                        }}
                        className="flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700/70"
                      >
                        <div>
                          <p className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
                            {opt.title}
                          </p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            {opt.desc}
                          </p>
                        </div>
                        {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />}
                      </button>
                    );
                  })}

                  <div className="my-1.5 h-px bg-neutral-100 dark:bg-neutral-700" />

                  <p className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium text-neutral-400">
                    Writing style
                  </p>
                  <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                    {(['concise', 'balanced', 'detailed'] as ResponseTone[]).map((tone) => {
                      const active = settings.responseTone === tone;
                      return (
                        <button
                          key={tone}
                          type="button"
                          onClick={() => {
                            setSettings((prev) => ({ ...prev, responseTone: tone }));
                            setModeMenuOpen(false);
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

            {/* Subtle active thread title when inside a conversation */}
            {activeThread && (
              <span className="hidden max-w-[260px] truncate border-l border-neutral-200 pl-3 text-xs text-neutral-500 lg:inline dark:border-neutral-700 dark:text-neutral-400">
                {activeThread.title}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (isTemporaryMode) {
                  setIsTemporaryMode(false);
                  setTemporaryMessages([]);
                  setActiveArtifactId(null);
                  notify('Returned to standard chat');
                } else {
                  setIsTemporaryMode(true);
                  setActiveThreadId(null);
                  setTemporaryMessages([]);
                  setActiveArtifactId(null);
                  notify('Temporary chat — not saved');
                }
              }}
              aria-label={isTemporaryMode ? 'Exit temporary chat' : 'Start temporary chat'}
              aria-pressed={isTemporaryMode}
              title="Temporary chat (not saved to history)"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                isTemporaryMode
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                  : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Temporary</span>
            </button>

            <button
              type="button"
              onClick={() => handleNewChat('chat')}
              aria-label="New chat"
              title="New chat (⌘K)"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <Plus className="h-[18px] w-[18px]" />
            </button>
          </div>
        </header>

        {/* Split Workspace: Chat Column + Resizable Studio Panel */}
        <div ref={splitContainerRef} className="relative flex min-h-0 flex-1 overflow-hidden">
          <main className="relative flex min-w-0 flex-1 flex-col">
            {isEmptyState ? (
              /* Clean Centered ChatGPT-Style Welcome Viewport */
              <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-10 sm:px-6">
                <div className="w-full max-w-[740px] space-y-7">
                  <div className="flex flex-col items-center text-center">
                    <div className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-2xl border border-neutral-200/90 bg-neutral-50 text-teal-700 dark:border-neutral-800 dark:bg-[#2A2A2A] dark:text-teal-400">
                      <LumaMark className="h-5 w-5" />
                    </div>
                    {isTemporaryMode && (
                      <p className="mb-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                        Temporary chat · Not saved to sidebar history
                      </p>
                    )}
                    <h1 className="text-3xl font-semibold tracking-tight text-balance text-neutral-900 sm:text-[2.125rem] dark:text-neutral-100">
                      What can I help with?
                    </h1>
                  </div>

                  <ChatComposer
                    value={composerValue}
                    onChange={setComposerValue}
                    toolMode={toolMode}
                    onToolModeChange={setToolMode}
                    visualAspectRatio={visualAspectRatio}
                    onVisualAspectRatioChange={setVisualAspectRatio}
                    slideCount={slideCount}
                    onSlideCountChange={setSlideCount}
                    attachments={attachments}
                    onAddAttachments={(added) => setAttachments((prev) => [...prev, ...added])}
                    onRemoveAttachment={(id) =>
                      setAttachments((prev) => prev.filter((a) => a.id !== id))
                    }
                    isBusy={isBusy}
                    onSubmit={handleSubmit}
                    onStop={() => abortRef.current?.abort()}
                    inputRef={composerInputRef}
                    fileInputRefExternal={fileInputRef}
                    centered
                  />

                  {/* Streamlined 4-Tool Starter Grid */}
                  <div className="mx-auto grid max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {STARTER_ACTIONS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.title}
                          type="button"
                          onClick={() => {
                            setToolMode(item.toolMode);
                            setComposerValue(item.prompt);
                            if (item.opensFilePicker) {
                              fileInputRef.current?.click();
                            } else {
                              composerInputRef.current?.focus();
                            }
                          }}
                          className="group flex items-start justify-between gap-3 rounded-2xl border border-neutral-200/80 bg-white px-4 py-3.5 text-left transition-all hover:border-neutral-300 hover:bg-neutral-50/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-800 dark:bg-[#262626] dark:hover:border-neutral-700 dark:hover:bg-[#2B2B2B]"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                                {item.title}
                              </p>
                              <p className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                                {item.subtitle}
                              </p>
                            </div>
                          </div>
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-300 transition-colors group-hover:text-neutral-600 dark:text-neutral-600 dark:group-hover:text-neutral-300" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              /* Active Conversation Viewport */
              <>
                <div
                  ref={messagesScrollRef}
                  onScroll={handleMessagesScroll}
                  className="flex-1 overflow-y-auto"
                >
                  <MessageList
                    messages={currentMessages}
                    isStreaming={isBusy}
                    activeArtifactId={activeArtifact?.id ?? null}
                    onOpenArtifact={(art) => setActiveArtifactId(art.id)}
                    onRegenerate={handleRegenerate}
                    onEditUserMessage={handleEditUserMessage}
                    onNotify={notify}
                  />
                  <div ref={messagesEndRef} />
                </div>

                {/* Floating Scroll-to-Bottom Button */}
                {showScrollBottom && (
                  <div className="pointer-events-none absolute right-0 bottom-32 left-0 z-10 flex justify-center">
                    <button
                      type="button"
                      onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
                      aria-label="Scroll to latest message"
                      className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 shadow-md transition-transform hover:scale-105 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-700 dark:bg-[#2A2A2A] dark:text-neutral-200 dark:hover:text-white"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                  </div>
                )}

                <div className="no-print shrink-0 bg-white px-4 pt-2 pb-4 sm:px-6 dark:bg-[#212121]">
                  <ChatComposer
                    value={composerValue}
                    onChange={setComposerValue}
                    toolMode={toolMode}
                    onToolModeChange={setToolMode}
                    visualAspectRatio={visualAspectRatio}
                    onVisualAspectRatioChange={setVisualAspectRatio}
                    slideCount={slideCount}
                    onSlideCountChange={setSlideCount}
                    attachments={attachments}
                    onAddAttachments={(added) => setAttachments((prev) => [...prev, ...added])}
                    onRemoveAttachment={(id) =>
                      setAttachments((prev) => prev.filter((a) => a.id !== id))
                    }
                    isBusy={isBusy}
                    onSubmit={handleSubmit}
                    onStop={() => abortRef.current?.abort()}
                    inputRef={composerInputRef}
                    fileInputRefExternal={fileInputRef}
                  />
                </div>
              </>
            )}
          </main>

          {/* Drag-to-Resize Studio Divider (Desktop lg+) */}
          {activeArtifact && (
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Resize Studio panel"
              aria-valuemin={MIN_STUDIO_WIDTH}
              aria-valuemax={MAX_STUDIO_WIDTH}
              aria-valuenow={Math.round(studioWidthPercent)}
              title="Drag to resize Studio (double-click to reset)"
              onPointerDown={handleStartStudioResize}
              onDoubleClick={() => setStudioWidthPercent(DEFAULT_STUDIO_WIDTH)}
              onKeyDown={handleResizeKeyDown}
              className="group relative hidden w-2 shrink-0 cursor-col-resize items-center justify-center bg-transparent transition-colors focus-visible:outline-2 focus-visible:outline-teal-700 lg:flex"
            >
              <div
                className={`h-full w-px transition-colors ${
                  isResizingStudio
                    ? 'bg-teal-600 dark:bg-teal-400'
                    : 'bg-neutral-200/80 group-hover:bg-teal-600/70 dark:bg-neutral-800 dark:group-hover:bg-teal-400/70'
                }`}
              />
              <div
                className={`pointer-events-none absolute flex h-9 w-1 rounded-full transition-opacity ${
                  isResizingStudio
                    ? 'bg-teal-600 opacity-100 dark:bg-teal-400'
                    : 'bg-neutral-400/70 opacity-0 group-hover:opacity-100 dark:bg-neutral-500'
                }`}
              />
            </div>
          )}

          {/* Split Interactive Studio Pane (Docs, Slides, Visuals) */}
          {activeArtifact && (
            <StudioPanel
              artifact={activeArtifact}
              widthPercent={studioWidthPercent}
              onUpdateArtifact={handleUpdateArtifact}
              onClose={() => setActiveArtifactId(null)}
              onRefineDocument={handleRefineDocument}
              onIterateVisual={handleIterateVisual}
              onNotify={notify}
              isRefining={isRefiningStudio}
            />
          )}
        </div>
      </div>

      {/* Full-Window Drag-and-Drop Overlay */}
      {isWindowDraggingFile && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-xs dark:bg-[#171717]/80"
        >
          <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-teal-700 bg-white px-10 py-8 shadow-lg dark:border-teal-400 dark:bg-[#242424]">
            <Upload className="h-7 w-7 text-teal-700 dark:text-teal-400" />
            <p className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Drop photos or documents to attach
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              PNG, JPG, WebP, PDF, TXT, Markdown, CSV, or JSON
            </p>
          </div>
        </div>
      )}

      {/* Quiet Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-neutral-900 px-4 py-2 text-xs font-medium text-white shadow-lg dark:bg-white dark:text-neutral-950"
        >
          {toastMessage}
        </div>
      )}

      {/* Minimal Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        onExportData={handleExportAllData}
        onResetDemoData={() => {
          setThreads(createSeedThreads());
          setActiveThreadId(null);
          setActiveArtifactId(null);
          setSettingsOpen(false);
          notify('Example conversations restored');
        }}
        onClearAllThreads={() => {
          setThreads([]);
          setActiveThreadId(null);
          setActiveArtifactId(null);
          setSettingsOpen(false);
          notify('All chats cleared');
        }}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
