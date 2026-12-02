import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EyeOff,
  FileText,
  Image as ImageIcon,
  LayoutPanelLeft,
  PanelLeftOpen,
  Paperclip,
  Plus,
  Presentation,
  Zap,
} from 'lucide-react';
import type {
  Attachment,
  ChatMessage,
  ChatThread,
  DocumentArtifact,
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
import { ChatComposer } from './components/ChatComposer';
import { MessageList } from './components/MessageList';
import { StudioPanel } from './components/StudioPanel';
import { SettingsModal } from './components/SettingsModal';

const STORAGE_THREADS_KEY = 'luma_workspace_threads_v1';
const STORAGE_SETTINGS_KEY = 'luma_workspace_settings_v1';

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

const STARTER_ACTIONS: Array<{
  title: string;
  subtitle: string;
  toolMode: ToolMode;
  prompt: string;
  icon: typeof FileText;
}> = [
  {
    title: 'Analyze photo or doc',
    subtitle: 'Summarize PDFs, receipts, notes, or screenshots',
    toolMode: 'chat',
    prompt: 'Summarize the key points and action items from ',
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

  const [composerValue, setComposerValue] = useState('');
  const [toolMode, setToolMode] = useState<ToolMode>('chat');
  const [visualAspectRatio, setVisualAspectRatio] = useState<'1:1' | '4:3' | '16:9'>('4:3');
  const [slideCount, setSlideCount] = useState<number>(6);
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isRefiningStudio, setIsRefiningStudio] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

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

  // Auto-collapse sidebar when Split Studio opens so Chat and Studio share full viewport cleanly
  useEffect(() => {
    if (activeArtifactId) {
      setSidebarOpen(false);
    }
  }, [activeArtifactId]);

  // Persist settings
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage error
    }
  }, [settings]);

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

  const latestThreadArtifact: StudioArtifact | null = useMemo(() => {
    for (let i = currentMessages.length - 1; i >= 0; i -= 1) {
      if (currentMessages[i].artifact) {
        return currentMessages[i].artifact ?? null;
      }
    }
    return null;
  }, [currentMessages]);

  // Auto-scroll smoothly when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentMessages.length, isBusy]);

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

  // Global keyboard shortcut: Cmd/Ctrl + K for New Chat
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleNewChat('chat');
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
    } catch {
      // Keep existing document intact on error
    } finally {
      setIsRefiningStudio(false);
    }
  };

  const handleIterateVisual = async (visual: VisualArtifact, nextPrompt: string) => {
    setIsRefiningStudio(true);
    try {
      const { artifact } = await generateVisualTool({
        prompt: nextPrompt,
        style: visual.style,
        aspectRatio: visual.aspectRatio,
      });
      handleUpdateArtifact({ ...artifact, id: visual.id });
    } catch {
      // Keep existing visual intact on error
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
  };

  const isEmptyState = currentMessages.length === 0;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-white text-neutral-900 dark:bg-[#212121] dark:text-[#ECECEC]">
      {/* Left Collapsible Sidebar */}
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={() => {
          if (window.innerWidth < 768) setSidebarOpen(false);
        }}
        onCollapseDesktop={() => setSidebarOpen(false)}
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
        onTogglePin={(id) =>
          setThreads((prev) =>
            prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t))
          )
        }
        onRenameThread={(id, nextTitle) =>
          setThreads((prev) =>
            prev.map((t) => (t.id === id ? { ...t, title: nextTitle } : t))
          )
        }
        onDeleteThread={handleDeleteThread}
        onToggleTheme={() =>
          setSettings((prev) => ({
            ...prev,
            theme: prev.theme === 'dark' ? 'light' : 'dark',
          }))
        }
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main Content Area (Chat + Optional Split Studio Canvas) */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimalist Top Bar (clutter-free, <= 56px height) */}
        <header className="no-print flex h-14 shrink-0 items-center justify-between gap-4 border-b border-neutral-200/70 px-3 sm:px-5 dark:border-neutral-800/80">
          <div className="flex min-w-0 items-center gap-2">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open sidebar"
                title="Open sidebar"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <PanelLeftOpen className="h-[18px] w-[18px]" />
              </button>
            )}

            <span className="text-base font-semibold tracking-tight whitespace-nowrap text-neutral-900 dark:text-neutral-100">
              Luma
            </span>

            {/* Subtle Reasoning Speed Selector */}
            <button
              type="button"
              onClick={() =>
                setSettings((prev) => ({
                  ...prev,
                  reasoningMode: prev.reasoningMode === 'fast' ? 'deep' : 'fast',
                }))
              }
              aria-label={`Switch reasoning mode, currently ${settings.reasoningMode}`}
              title="Toggle Fast vs Deep reasoning"
              className="ml-1 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
            >
              <Zap className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>{settings.reasoningMode === 'deep' ? 'Deep' : 'Fast'}</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {latestThreadArtifact && (
              <button
                type="button"
                onClick={() =>
                  setActiveArtifactId((prev) => (prev ? null : latestThreadArtifact.id))
                }
                aria-label={activeArtifact ? 'Hide Studio panel' : 'Open Studio panel'}
                aria-pressed={Boolean(activeArtifact)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeArtifact
                    ? 'border-teal-700/60 bg-teal-50/70 text-teal-800 dark:border-teal-400/50 dark:bg-teal-950/40 dark:text-teal-300'
                    : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'
                }`}
              >
                <LayoutPanelLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Studio</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (isTemporaryMode) {
                  setIsTemporaryMode(false);
                  setTemporaryMessages([]);
                  setActiveArtifactId(null);
                } else {
                  setIsTemporaryMode(true);
                  setActiveThreadId(null);
                  setTemporaryMessages([]);
                  setActiveArtifactId(null);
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
              title="New chat"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <Plus className="h-[18px] w-[18px]" />
            </button>
          </div>
        </header>

        {/* Split Workspace: Chat Column + Optional Studio Panel */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="flex min-w-0 flex-1 flex-col">
            {isEmptyState ? (
              /* Clean Centered ChatGPT-Style Welcome Viewport */
              <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-10 sm:px-6">
                <div className="w-full max-w-3xl space-y-8">
                  <div className="text-center">
                    {isTemporaryMode && (
                      <p className="mb-2 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                        Temporary chat · Not saved to sidebar history
                      </p>
                    )}
                    <h1 className="text-3xl font-semibold tracking-tight text-balance text-neutral-900 sm:text-4xl dark:text-neutral-100">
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
                    centered
                  />

                  {/* Minimal 4-Tool Starter Row */}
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
                            composerInputRef.current?.focus();
                          }}
                          className="flex items-start gap-3 rounded-2xl border border-neutral-200/90 bg-white px-4 py-3 text-left transition-colors hover:border-neutral-300 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-800 dark:bg-[#262626] dark:hover:border-neutral-700 dark:hover:bg-[#2B2B2B]"
                        >
                          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                              {item.title}
                            </p>
                            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                              {item.subtitle}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              /* Active Conversation Viewport */
              <>
                <div className="flex-1 overflow-y-auto">
                  <MessageList
                    messages={currentMessages}
                    isStreaming={isBusy}
                    activeArtifactId={activeArtifact?.id ?? null}
                    onOpenArtifact={(art) => setActiveArtifactId(art.id)}
                    onRegenerate={handleRegenerate}
                    onEditUserMessage={handleEditUserMessage}
                  />
                  <div ref={messagesEndRef} />
                </div>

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
                  />
                </div>
              </>
            )}
          </main>

          {/* Split Interactive Studio Pane (Docs, Slides, Visuals) */}
          {activeArtifact && (
            <StudioPanel
              artifact={activeArtifact}
              onUpdateArtifact={handleUpdateArtifact}
              onClose={() => setActiveArtifactId(null)}
              onRefineDocument={handleRefineDocument}
              onIterateVisual={handleIterateVisual}
              isRefining={isRefiningStudio}
            />
          )}
        </div>
      </div>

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
        }}
        onClearAllThreads={() => {
          setThreads([]);
          setActiveThreadId(null);
          setActiveArtifactId(null);
          setSettingsOpen(false);
        }}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
