import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUpRight,
  Code2,
  Folder,
  Image as ImageIcon,
  MessageSquareDashed,
  Paperclip,
  Plus,
  Presentation,
  Upload,
  X,
} from 'lucide-react';
import type {
  ActivityStep,
  ArtifactComment,
  Attachment,
  ChatMessage,
  ChatThread,
  DocumentArtifact,
  ProjectColor,
  ProjectFolder,
  SearchReference,
  SidebarMode,
  SkillCategory,
  StudioArtifact,
  ToolMode,
  UserSettings,
  VisualArtifact,
  WorkspaceSkill,
  WorkspaceView,
} from './types/chat';
import {
  buildConversationContextSummary,
  excludeSkippedPdfs,
  finalizeActivitySteps,
  formatArtifactCommentsForChat,
  generateThreadTitle,
  getNextSidebarMode,
  shouldAutoRenameThread,
  slugifySkillName,
  upsertActivityStep,
} from './utils/chatLogic';
import {
  createDefaultSkills,
  createLongSampleThread,
  createSeedProjects,
  createSeedThreads,
  LONG_SAMPLE_THREAD_ID,
} from './utils/seedData';
import {
  generateConversationTitle,
  generateDocumentTool,
  generateHtmlTool,
  generateSlidesTool,
  generateVisualTool,
  streamChatCompletion,
  StreamInterruptedError,
} from './services/api';
import { Sidebar } from './components/Sidebar';
import { getSidebarToggleMeta, SidebarStateIcon } from './components/SidebarStateIcon';
import { ChatComposer, filesToAttachments } from './components/ChatComposer';
import { MessageList } from './components/MessageList';
import { MessageDotNav } from './components/MessageDotNav';
import { StudioPanel } from './components/StudioPanel';
import { SourcesPanel } from './components/AssistantMetaBlocks';
import { SettingsPage } from './components/SettingsPage';
import { SkillsPage } from './components/SkillsPage';
import { LumaMark } from './components/LumaMark';

const STORAGE_THREADS_KEY = 'luma_workspace_threads_v2';
const STORAGE_PROJECTS_KEY = 'luma_workspace_projects_v1';
const STORAGE_SETTINGS_KEY = 'luma_workspace_settings_v1';
const STORAGE_SKILLS_KEY = 'luma_workspace_skills_v1';
const STORAGE_STUDIO_WIDTH_KEY = 'luma_studio_width_v1';
const STORAGE_SIDEBAR_MODE_KEY = 'luma_sidebar_mode_v1';
const STORAGE_LONG_CHAT_SEEDED_KEY = 'luma_long_chat_seeded_v2';

const DEFAULT_STUDIO_WIDTH = 52;
const MIN_STUDIO_WIDTH = 34;
const MAX_STUDIO_WIDTH = 68;

const DEFAULT_SETTINGS: UserSettings = {
  theme: 'light',
  model: 'luna',
  reasoningMode: 'fast',
  responseTone: 'balanced',
  customInstructions: '',
  autoGenerateTitles: true,
};

function loadInitialProjects(): ProjectFolder[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (!raw) return createSeedProjects();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Ignore corrupt storage
  }
  return createSeedProjects();
}

function sanitizeLoadedThreads(rawThreads: unknown[]): ChatThread[] {
  return rawThreads.map((rawThread) => {
    const thread = rawThread as ChatThread;
    return {
      ...thread,
      messages: Array.isArray(thread.messages)
        ? thread.messages.map((rawMsg) => {
            const copy = { ...rawMsg } as ChatMessage & { thinking?: unknown };
            delete copy.thinking;
            if (copy.role === 'assistant' && copy.streamStatus === 'streaming') {
              copy.streamStatus = 'interrupted';
              copy.error = 'Response was interrupted before completion. Please try again.';
              copy.activitySteps = finalizeActivitySteps(
                Array.isArray(copy.activitySteps) ? copy.activitySteps : [],
                'interrupted'
              );
            }
            // Never retain metadata text absent from the saved public answer or unfinalized turns.
            copy.citationSupports =
              copy.streamStatus === 'done' && Array.isArray(copy.citationSupports)
                ? copy.citationSupports.filter(
                    (support) =>
                      typeof support?.text === 'string' &&
                      support.text.trim().length > 0 &&
                      typeof copy.content === 'string' &&
                      copy.content.includes(support.text)
                  )
                : undefined;
            return copy as ChatMessage;
          })
        : [],
    };
  });
}

function loadInitialThreads(): ChatThread[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_THREADS_KEY);
    if (!raw) {
      window.localStorage.setItem(STORAGE_LONG_CHAT_SEEDED_KEY, '1');
      return createSeedThreads();
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const sanitized = sanitizeLoadedThreads(parsed);
      const alreadySeeded = window.localStorage.getItem(STORAGE_LONG_CHAT_SEEDED_KEY) === '1';
      if (!alreadySeeded) {
        window.localStorage.setItem(STORAGE_LONG_CHAT_SEEDED_KEY, '1');
        const withoutOldSample = sanitized.filter((t) => t.id !== LONG_SAMPLE_THREAD_ID);
        return [createLongSampleThread(), ...withoutOldSample];
      }
      return sanitized;
    }
  } catch {
    // Ignore corrupt storage
  }
  return createSeedThreads();
}

function loadInitialSidebarMode(): SidebarMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_SIDEBAR_MODE_KEY);
    if (saved === 'expanded' || saved === 'mini' || saved === 'hidden') {
      return saved;
    }
  } catch {
    // Ignore storage error
  }
  if (typeof window === 'undefined') return 'expanded';
  if (window.innerWidth >= 768) return 'expanded';
  return 'mini';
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

function loadInitialSkills(): WorkspaceSkill[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_SKILLS_KEY);
    if (!raw) return createDefaultSkills();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // Ignore corrupt storage
  }
  return createDefaultSkills();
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
  icon: typeof ImageIcon;
}> = [
  {
    title: 'Analyze photo or doc',
    subtitle: 'Summarize notes, receipts, or screenshots',
    toolMode: 'chat',
    prompt: 'Summarize the key points and action items from the attached file.',
    opensFilePicker: true,
    icon: Paperclip,
  },
  {
    title: 'Create an image',
    subtitle: 'Design crisp illustrations, posters, or diagrams (.svg / .png)',
    toolMode: 'visual',
    prompt: 'Create a minimalist geometric illustration of a quiet coastal lighthouse at dawn.',
    icon: ImageIcon,
  },
  {
    title: 'Design a PPT deck',
    subtitle: 'Build slides with live preview, annotations, and .pptx export',
    toolMode: 'slides',
    prompt: 'Design a 6-slide presentation on practical habits for deep focus in remote teams.',
    icon: Presentation,
  },
  {
    title: 'Build an HTML page',
    subtitle: 'Create an interactive webpage, prototype, or calculator (.html)',
    toolMode: 'html',
    prompt: 'Build a clean interactive pricing comparison card with monthly/annual toggle.',
    icon: Code2,
  },
];

export default function App() {
  const [projects, setProjects] = useState<ProjectFolder[]>(loadInitialProjects);
  const [threads, setThreads] = useState<ChatThread[]>(loadInitialThreads);
  const [settings, setSettings] = useState<UserSettings>(loadInitialSettings);
  const [skills, setSkills] = useState<WorkspaceSkill[]>(loadInitialSkills);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() =>
    threads.some((t) => t.id === LONG_SAMPLE_THREAD_ID) ? LONG_SAMPLE_THREAD_ID : null
  );
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [temporaryMessages, setTemporaryMessages] = useState<ChatMessage[]>([]);
  const [isTemporaryMode, setIsTemporaryMode] = useState(false);

  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(loadInitialSidebarMode);
  const [activeView, setActiveView] = useState<WorkspaceView>('chat');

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
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [expandedActivityById, setExpandedActivityById] = useState<Record<string, boolean>>({});
  const [sourcesPanelState, setSourcesPanelState] = useState<{
    messageId: string;
    highlightedSourceId: string | null;
  } | null>(null);
  const [isWindowDraggingFile, setIsWindowDraggingFile] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const prevThreadIdRef = useRef<string | null>(activeThreadId);
  const prevMessageCountRef = useRef<number>(
    threads.find((t) => t.id === activeThreadId)?.messages.length ?? 0
  );
  const threadsRef = useRef<ChatThread[]>(threads);
  threadsRef.current = threads;
  const runTurnLockRef = useRef(false);
  const inFlightTitleThreadsRef = useRef<Set<string>>(new Set());
  const titleEpochByThreadRef = useRef<Map<string, number>>(new Map());
  const workspaceResetEpochRef = useRef(0);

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

  // Persist projects
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(projects));
    } catch {
      // Ignore storage error
    }
  }, [projects]);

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

  // Persist 3-state sidebar mode (never auto-close when opening a chat)
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SIDEBAR_MODE_KEY, sidebarMode);
    } catch {
      // Ignore storage error
    }
  }, [sidebarMode]);

  const cycleSidebarMode = useCallback(() => {
    setSidebarMode((prev) => getNextSidebarMode(prev));
  }, []);

  // Persist settings, skills & studio width
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage error
    }
  }, [settings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SKILLS_KEY, JSON.stringify(skills));
    } catch {
      // Ignore storage error
    }
  }, [skills]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_STUDIO_WIDTH_KEY, String(Math.round(studioWidthPercent)));
    } catch {
      // Ignore storage error
    }
  }, [studioWidthPercent]);

  const enabledSkills = useMemo(() => skills.filter((s) => s.enabled), [skills]);

  const activeThread = useMemo(
    () => (isTemporaryMode ? null : threads.find((t) => t.id === activeThreadId) ?? null),
    [threads, activeThreadId, isTemporaryMode]
  );

  const currentProject = useMemo(() => {
    const projId = activeThread ? activeThread.projectId : activeProjectId;
    if (!projId) return null;
    return projects.find((p) => p.id === projId) ?? null;
  }, [activeThread, activeProjectId, projects]);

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

  const activeSourcesMessage = useMemo(
    () =>
      sourcesPanelState
        ? currentMessages.find((m) => m.id === sourcesPanelState.messageId) ?? null
        : null,
    [currentMessages, sourcesPanelState]
  );

  const handleToggleActivityExpanded = useCallback((messageId: string) => {
    setExpandedActivityById((prev) => ({
      ...prev,
      [messageId]: !prev[messageId],
    }));
  }, []);

  const handleOpenSources = useCallback((messageId: string, ref?: SearchReference) => {
    setSourcesPanelState((prev) => {
      if (!ref && prev?.messageId === messageId && !prev.highlightedSourceId) {
        return null;
      }
      return {
        messageId,
        highlightedSourceId: ref?.id ?? null,
      };
    });
  }, []);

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

  // Scroll to top when opening an existing thread; scroll to bottom only when new messages arrive
  useEffect(() => {
    const threadSwitched = prevThreadIdRef.current !== activeThreadId;
    const messageAdded = !threadSwitched && currentMessages.length > prevMessageCountRef.current;

    if (threadSwitched) {
      if (messagesScrollRef.current) {
        messagesScrollRef.current.scrollTop = 0;
      }
      setShowScrollBottom(false);
    } else if (messageAdded || isBusy) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }

    prevThreadIdRef.current = activeThreadId;
    prevMessageCountRef.current = currentMessages.length;
  }, [activeThreadId, currentMessages.length, isBusy]);

  const handleJumpToMessage = useCallback((messageId: string) => {
    setHighlightedMessageId(messageId);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMessageId(null);
      highlightTimerRef.current = null;
    }, 1400);
  }, []);

  const handleMessagesScroll = () => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 180);
  };

  const handleNewChat = useCallback((nextToolMode: ToolMode = 'chat', projectId: string | null = null) => {
    abortRef.current?.abort();
    setIsBusy(false);
    setActiveView('chat');
    setActiveThreadId(null);
    setActiveProjectId(projectId);
    setTemporaryMessages([]);
    setIsTemporaryMode(false);
    setActiveArtifactId(null);
    setSourcesPanelState(null);
    setToolMode(nextToolMode);
    setAttachments([]);
    setComposerValue('');
    window.setTimeout(() => composerInputRef.current?.focus(), 40);
  }, []);

  const handleToggleTemporaryChat = useCallback(() => {
    abortRef.current?.abort();
    setIsBusy(false);
    setActiveView('chat');
    setActiveThreadId(null);
    setActiveProjectId(null);
    setTemporaryMessages([]);
    setActiveArtifactId(null);
    setSourcesPanelState(null);
    setAttachments([]);
    setComposerValue('');
    setIsTemporaryMode((prev) => !prev);
    window.setTimeout(() => composerInputRef.current?.focus(), 40);
  }, []);

  // Global keyboard shortcuts: Cmd/Ctrl + K (New Chat), Cmd/Ctrl + B (Cycle 3-State Sidebar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleNewChat('chat', null);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        cycleSidebarMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cycleSidebarMode, handleNewChat]);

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

  const [skippedPdfMessages, setSkippedPdfMessages] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const handleSkipSavedPdfs = (messageId: string) => {
    if (isBusy) return;
    setSkippedPdfMessages((previous) => new Set([...previous, messageId]));
  };

  const maybeAutoRenameThread = useCallback(
    async (
      sessionThreadId: string | null,
      temporary: boolean,
      conversationMessages: ChatMessage[]
    ) => {
      if (!settings.autoGenerateTitles || temporary || !sessionThreadId) return;
      if (inFlightTitleThreadsRef.current.has(sessionThreadId)) return;

      const targetThread = threadsRef.current.find((t) => t.id === sessionThreadId);
      if (!targetThread) return;
      if (
        !shouldAutoRenameThread(
          {
            title: targetThread.title,
            titleLockedByUser: targetThread.titleLockedByUser,
            titleAutoGenerated: targetThread.titleAutoGenerated,
            messages: conversationMessages,
          },
          settings.autoGenerateTitles
        )
      ) {
        return;
      }

      const compactMessages = conversationMessages
        .filter((m) => !m.error && m.content.trim().length > 0)
        .slice(-6)
        .map((m) => ({
          role: m.role,
          content: m.content.trim().slice(0, 600),
        }));
      if (compactMessages.length === 0) return;

      const requestResetEpoch = workspaceResetEpochRef.current;
      const requestThreadEpoch = titleEpochByThreadRef.current.get(sessionThreadId) ?? 0;
      inFlightTitleThreadsRef.current.add(sessionThreadId);

      try {
        const generated = await generateConversationTitle({
          model: settings.model,
          messages: compactMessages,
        });
        if (!generated) return;
        if (workspaceResetEpochRef.current !== requestResetEpoch) return;
        if ((titleEpochByThreadRef.current.get(sessionThreadId) ?? 0) !== requestThreadEpoch) {
          return;
        }

        setThreads((prev) =>
          prev.map((t) => {
            if (t.id !== sessionThreadId || t.titleLockedByUser || t.titleAutoGenerated) {
              return t;
            }
            return { ...t, title: generated, titleAutoGenerated: true };
          })
        );
      } finally {
        inFlightTitleThreadsRef.current.delete(sessionThreadId);
      }
    },
    [settings.autoGenerateTitles, settings.model]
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
      const requestHistory = excludeSkippedPdfs(history, skippedPdfMessages);
      const lastUser = [...requestHistory].reverse().find((message) => message.role === 'user');
      const requestAttachments =
        lastUser && skippedPdfMessages.has(lastUser.id)
          ? lastUser.attachments ?? []
          : promptAttachments;
      const conversationContext = buildConversationContextSummary(requestHistory.slice(0, -1));

      const startedAt = Date.now();
      const studioStepLabel: Record<Exclude<ToolMode, 'chat'>, { label: string; detail: string }> = {
        doc: {
          label: 'Drafting structured document',
          detail: 'Organizing sections, headings, and key takeaways in Doc Studio',
        },
        slides: {
          label: `Designing ${slideCount}-slide presentation`,
          detail: 'Structuring narrative flow, layouts, and visual hierarchy',
        },
        visual: {
          label: `Designing ${visualAspectRatio} visual artwork`,
          detail: 'Composing vector geometry, color palette, and clean layout',
        },
        html: {
          label: 'Building interactive HTML prototype',
          detail: conversationContext
            ? 'Translating recent conversation context into a self-contained HTML5 page'
            : 'Writing responsive layout, styling, and interactive script',
        },
      };

      const initialSteps: ActivityStep[] =
        mode === 'chat'
          ? [
              {
                id: 'step-analyze',
                kind: 'analyze',
                label: 'Understanding your request',
                status: 'running',
              },
            ]
          : [
              {
                id: 'step-analyze',
                kind: 'analyze',
                label: conversationContext
                  ? 'Reviewing conversation context & request'
                  : 'Understanding your request',
                status: 'done',
              },
              {
                id: 'step-tool',
                kind: 'tool',
                label: studioStepLabel[mode].label,
                detail: studioStepLabel[mode].detail,
                status: 'running',
              },
            ];

      runTurnLockRef.current = true;
      updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
        msgs.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                startedAt,
                activitySteps: initialSteps,
                streamStatus: 'streaming',
                error: undefined,
              }
            : m
        )
      );

      const controller = new AbortController();
      abortRef.current = controller;
      setIsBusy(true);

      let completedAssistantText = '';
      let turnSucceeded = false;

      try {
        if (mode === 'doc') {
          const { summary, artifact } = await generateDocumentTool({
            model: settings.model,
            prompt: promptText,
            conversationContext,
            attachments: requestAttachments,
            signal: controller.signal,
          });
          const elapsed = Math.max(300, Date.now() - startedAt);
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: summary,
                    artifact,
                    thinkingDurationMs: elapsed,
                    activitySteps: finalizeActivitySteps(m.activitySteps, 'done'),
                    streamStatus: 'done',
                    error: undefined,
                  }
                : m
            )
          );
          setActiveArtifactId(artifact.id);
          completedAssistantText = `${artifact.title}: ${summary}`;
          turnSucceeded = true;
        } else if (mode === 'slides') {
          const { summary, artifact } = await generateSlidesTool({
            model: settings.model,
            prompt: promptText,
            slideCount,
            conversationContext,
            attachments: requestAttachments,
            signal: controller.signal,
          });
          const elapsed = Math.max(300, Date.now() - startedAt);
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: summary,
                    artifact,
                    thinkingDurationMs: elapsed,
                    activitySteps: finalizeActivitySteps(m.activitySteps, 'done'),
                    streamStatus: 'done',
                    error: undefined,
                  }
                : m
            )
          );
          setActiveArtifactId(artifact.id);
          completedAssistantText = `${artifact.title}: ${summary}`;
          turnSucceeded = true;
        } else if (mode === 'visual') {
          const { summary, artifact } = await generateVisualTool({
            model: settings.model,
            prompt: promptText,
            aspectRatio: visualAspectRatio,
            conversationContext,
            signal: controller.signal,
          });
          const elapsed = Math.max(300, Date.now() - startedAt);
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: summary,
                    artifact,
                    thinkingDurationMs: elapsed,
                    activitySteps: finalizeActivitySteps(m.activitySteps, 'done'),
                    streamStatus: 'done',
                    error: undefined,
                  }
                : m
            )
          );
          setActiveArtifactId(artifact.id);
          completedAssistantText = `${artifact.title}: ${summary}`;
          turnSucceeded = true;
        } else if (mode === 'html') {
          const { summary, artifact } = await generateHtmlTool({
            model: settings.model,
            prompt: promptText,
            conversationContext,
            attachments: requestAttachments,
            signal: controller.signal,
          });
          const elapsed = Math.max(300, Date.now() - startedAt);
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: summary,
                    artifact,
                    thinkingDurationMs: elapsed,
                    activitySteps: finalizeActivitySteps(m.activitySteps, 'done'),
                    streamStatus: 'done',
                    error: undefined,
                  }
                : m
            )
          );
          setActiveArtifactId(artifact.id);
          completedAssistantText = `${artifact.title}: ${summary}`;
          turnSucceeded = true;
        } else {
          let receivedDuration = false;
          const fullText = await streamChatCompletion({
            messages: requestHistory,
            model: settings.model,
            reasoningMode: settings.reasoningMode,
            responseTone: settings.responseTone,
            customInstructions: settings.customInstructions,
            activeSkills: enabledSkills.map((s) => ({
              name: s.name,
              slug: s.slug,
              instructions: s.instructions,
            })),
            useWebSearch: true,
            signal: controller.signal,
            onActivity: (step) => {
              updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
                msgs.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, activitySteps: upsertActivityStep(m.activitySteps, step) }
                    : m
                )
              );
            },
            onThinkingDuration: (ms) => {
              receivedDuration = true;
              updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
                msgs.map((m) =>
                  m.id === assistantMsgId ? { ...m, thinkingDurationMs: ms } : m
                )
              );
            },
            onSearchQueries: (queries) => {
              updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
                msgs.map((m) =>
                  m.id === assistantMsgId ? { ...m, searchQueries: queries } : m
                )
              );
            },
            onReferences: (refs) => {
              updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
                msgs.map((m) =>
                  m.id === assistantMsgId ? { ...m, references: refs } : m
                )
              );
            },
            onCitationSupports: (supports) => {
              updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
                msgs.map((m) =>
                  m.id === assistantMsgId ? { ...m, citationSupports: supports } : m
                )
              );
            },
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

          if (!fullText.trim()) {
            throw new Error(
              `No response was returned by ${settings.model === 'gemini' ? 'Gemini' : 'Luna'}. Please try again.`
            );
          }

          const totalElapsed = Math.max(300, Date.now() - startedAt);
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    thinkingDurationMs: receivedDuration ? m.thinkingDurationMs : totalElapsed,
                    activitySteps: finalizeActivitySteps(m.activitySteps, 'done'),
                    streamStatus: 'done',
                  }
                : m
            )
          );
          completedAssistantText = fullText;
          turnSucceeded = true;
        }
      } catch (err) {
        if ((err instanceof DOMException && err.name === 'AbortError') || controller.signal.aborted) {
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    activitySteps: finalizeActivitySteps(m.activitySteps, 'stopped'),
                    streamStatus: 'stopped',
                  }
                : m
            )
          );
        } else {
          const message = err instanceof Error ? err.message : 'Something went wrong.';
          const isInterrupted =
            err instanceof StreamInterruptedError || /interrupted before completion/i.test(message);
          const failureStatus = isInterrupted ? 'interrupted' : 'failed';
          updateMessagesForSession(sessionThreadId, temporary, (msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    activitySteps: finalizeActivitySteps(m.activitySteps, failureStatus),
                    streamStatus: failureStatus,
                    error: message,
                  }
                : m
            )
          );
        }
      } finally {
        runTurnLockRef.current = false;
        setIsBusy(false);
        abortRef.current = null;
      }

      if (turnSucceeded && completedAssistantText.trim()) {
        const snapshotForTitle: ChatMessage[] = [
          ...requestHistory,
          {
            id: assistantMsgId,
            role: 'assistant',
            content: completedAssistantText,
            createdAt: Date.now(),
          },
        ];
        void maybeAutoRenameThread(sessionThreadId, temporary, snapshotForTitle);
      }
    },
    [
      enabledSkills,
      maybeAutoRenameThread,
      settings.customInstructions,
      settings.model,
      settings.reasoningMode,
      settings.responseTone,
      skippedPdfMessages,
      slideCount,
      updateMessagesForSession,
      visualAspectRatio,
    ]
  );

  const handleSubmit = async () => {
    const trimmed = composerValue.trim();
    if (isBusy || runTurnLockRef.current || (!trimmed && attachments.length === 0)) return;
    runTurnLockRef.current = true;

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
      startedAt: now + 1,
      toolMode,
      streamStatus: 'streaming',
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
        titleAutoGenerated: false,
        projectId: activeProjectId,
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
    if (isBusy || runTurnLockRef.current) return;
    const msgIdx = currentMessages.findIndex((m) => m.id === assistantMessageId);
    if (msgIdx <= 0 || currentMessages[msgIdx].studioRevisionSourceMessageId) return;

    const historyUpToUser = currentMessages.slice(0, msgIdx);
    const lastUserMsg = [...historyUpToUser].reverse().find((m) => m.role === 'user');
    if (!lastUserMsg) return;

    runTurnLockRef.current = true;
    updateMessagesForSession(activeThreadId, isTemporaryMode, (msgs) =>
      msgs.map((m) =>
        m.id === assistantMessageId
          ? {
              ...m,
              content: '',
              startedAt: Date.now(),
              thinkingDurationMs: undefined,
              searchQueries: undefined,
              references: undefined,
              citationSupports: undefined,
              activitySteps: undefined,
              streamStatus: 'streaming',
              error: undefined,
            }
          : m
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
    if (isBusy || runTurnLockRef.current) return;
    const idx = currentMessages.findIndex((m) => m.id === messageId);
    if (idx === -1 || currentMessages[idx].role !== 'user' || currentMessages[idx].studioRevisionSourceMessageId) return;
    runTurnLockRef.current = true;

    const editedUser: ChatMessage = {
      ...currentMessages[idx],
      content: nextContent,
    };
    const nextAssistant: ChatMessage = {
      id: `msg-a-${Date.now()}`,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      startedAt: Date.now(),
      toolMode: editedUser.toolMode ?? 'chat',
      streamStatus: 'streaming',
    };
    setSourcesPanelState(null);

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
        model: settings.model,
        prompt: doc.title,
        existingContent: doc.content,
        refinementInstruction: instruction,
      });
      handleUpdateArtifact({ ...artifact, id: doc.id, comments: doc.comments });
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
        model: settings.model,
        prompt: nextPrompt,
        style: nextStyle || visual.style,
        aspectRatio: visual.aspectRatio,
      });
      handleUpdateArtifact({ ...artifact, id: visual.id, comments: visual.comments });
      notify('Image updated');
    } catch {
      notify('Could not regenerate image');
    } finally {
      setIsRefiningStudio(false);
    }
  };

  // Send all artifact annotation comments straight into chat and update the artifact
  const handleSendCommentsToChat = async (
    artifact: StudioArtifact,
    openComments: ArtifactComment[]
  ) => {
    const formattedPrompt = formatArtifactCommentsForChat(artifact, openComments);
    if (!formattedPrompt || isBusy || isRefiningStudio) return;

    const sourceMessage = [...currentMessages].reverse().find((m) => m.artifact?.id === artifact.id);
    if (!sourceMessage) return;

    const now = Date.now();
    const submittedCommentIds = new Set(openComments.map((c) => c.id));

    const userMsg: ChatMessage = {
      id: `msg-u-${now}`,
      role: 'user',
      content: formattedPrompt,
      createdAt: now,
      studioRevisionSourceMessageId: sourceMessage.id,
      toolMode:
        artifact.type === 'slides'
          ? 'slides'
          : artifact.type === 'visual'
            ? 'visual'
            : artifact.type === 'html'
              ? 'html'
              : 'doc',
    };
    const assistantMsg: ChatMessage = {
      id: `msg-a-${now + 1}`,
      role: 'assistant',
      content: '',
      createdAt: now + 1,
      studioRevisionSourceMessageId: sourceMessage.id,
      toolMode: userMsg.toolMode,
    };

    // Leave comments actionable until a successful revision exists.
    updateMessagesForSession(activeThreadId, isTemporaryMode, (msgs) => [
      ...msgs,
      userMsg,
      assistantMsg,
    ]);

    setIsBusy(true);
    setIsRefiningStudio(true);

    try {
      let summary = '';
      let nextArtifact: StudioArtifact;

      if (artifact.type === 'document') {
        const res = await generateDocumentTool({
          model: settings.model,
          prompt: artifact.title,
          existingContent: artifact.content,
          refinementInstruction: formattedPrompt,
        });
        summary = res.summary;
        nextArtifact = res.artifact;
      } else if (artifact.type === 'slides') {
        const res = await generateSlidesTool({
          model: settings.model,
          prompt: artifact.title,
          slideCount: artifact.slides.length,
          theme: artifact.theme,
          existingSlides: artifact.slides,
          refinementInstruction: formattedPrompt,
        });
        summary = res.summary;
        nextArtifact = res.artifact;
      } else if (artifact.type === 'visual') {
        const res = await generateVisualTool({
          model: settings.model,
          prompt: artifact.prompt,
          style: artifact.style,
          aspectRatio: artifact.aspectRatio,
          existingSvg: artifact.svgMarkup,
          refinementInstruction: formattedPrompt,
        });
        summary = res.summary;
        nextArtifact = res.artifact;
      } else {
        const res = await generateHtmlTool({
          model: settings.model,
          prompt: artifact.title,
          existingHtml: artifact.html,
          refinementInstruction: formattedPrompt,
        });
        summary = res.summary;
        nextArtifact = res.artifact;
      }

      updateMessagesForSession(activeThreadId, isTemporaryMode, (msgs) => {
        // A temporary session may have been discarded while the request was in flight.
        if (!msgs.some((m) => m.id === assistantMsg.id)) return msgs;

        return msgs.map((m) => {
          if (m.id === assistantMsg.id) {
            return { ...m, content: summary, artifact: nextArtifact, error: undefined };
          }
          const source = m.artifact;
          if (m.id !== sourceMessage.id || !source || source.id !== artifact.id) return m;

          // Read from current state so edits and comments added while waiting survive.
          return {
            ...m,
            artifact: {
              ...source,
              comments: (source.comments ?? []).map((comment) =>
                submittedCommentIds.has(comment.id) ? { ...comment, resolved: true } : comment
              ),
              updatedAt: nextArtifact.updatedAt,
            },
          };
        });
      });
      // Don't reopen Studio or replace a different artifact the user opened meanwhile.
      setActiveArtifactId((selected) => selected === artifact.id ? nextArtifact.id : selected);
      notify('Applied comments and updated artifact');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not apply comments.';
      updateMessagesForSession(activeThreadId, isTemporaryMode, (msgs) =>
        msgs.map((m) =>
          m.id === assistantMsg.id
            ? { ...m, error: message }
            : m
        )
      );
    } finally {
      if (!runTurnLockRef.current) setIsBusy(false);
      setIsRefiningStudio(false);
    }
  };

  // Or draft all artifact comments into the chatbox so the user can add notes before sending
  const handleInsertCommentsToComposer = (
    artifact: StudioArtifact,
    openComments: ArtifactComment[]
  ) => {
    const formatted = formatArtifactCommentsForChat(artifact, openComments);
    if (!formatted) return;
    setComposerValue((prev) => (prev.trim() ? `${prev.trim()}\n\n${formatted}` : formatted));
    setToolMode(
      artifact.type === 'slides'
        ? 'slides'
        : artifact.type === 'visual'
          ? 'visual'
          : artifact.type === 'html'
            ? 'html'
            : 'doc'
    );
    window.setTimeout(() => composerInputRef.current?.focus(), 40);
    notify('Comments added to chatbox');
  };

  const handleSelectThread = (threadId: string) => {
    abortRef.current?.abort();
    setIsBusy(false);
    setActiveView('chat');
    setIsTemporaryMode(false);
    setActiveThreadId(threadId);

    const chosen = threads.find((t) => t.id === threadId);
    setActiveProjectId(chosen?.projectId ?? null);
    // Keep Studio closed until the user clicks an artifact card, and never auto-close sidebar
    setActiveArtifactId(null);
    setSourcesPanelState(null);
  };

  const handleDeleteThread = (threadId: string) => {
    titleEpochByThreadRef.current.set(
      threadId,
      (titleEpochByThreadRef.current.get(threadId) ?? 0) + 1
    );
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (activeThreadId === threadId) {
      setActiveThreadId(null);
      setActiveArtifactId(null);
      setSourcesPanelState(null);
    }
    notify('Conversation deleted');
  };

  const handleCreateProject = (name: string, color: ProjectColor) => {
    const proj: ProjectFolder = {
      id: `proj-${Date.now()}`,
      name,
      color,
      createdAt: Date.now(),
    };
    setProjects((prev) => [proj, ...prev]);
    notify(`Created project "${name}"`);
  };

  const handleRenameProject = (projectId: string, nextName: string) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, name: nextName } : p))
    );
    notify('Project renamed');
  };

  const handleDeleteProject = (projectId: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    setThreads((prev) =>
      prev.map((t) => (t.projectId === projectId ? { ...t, projectId: null } : t))
    );
    if (activeProjectId === projectId) {
      setActiveProjectId(null);
    }
    notify('Project deleted (chats kept)');
  };

  const handleMoveThreadToProject = (threadId: string, projectId: string | null) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === threadId ? { ...t, projectId } : t))
    );
    if (activeThreadId === threadId) {
      setActiveProjectId(projectId);
    }
    if (projectId) {
      const target = projects.find((p) => p.id === projectId);
      notify(target ? `Moved to ${target.name}` : 'Moved to project');
    } else {
      notify('Removed from project');
    }
  };

  const handleToggleSkill = useCallback(
    (skillId: string) => {
      setSkills((prev) =>
        prev.map((s) => {
          if (s.id !== skillId) return s;
          const nextEnabled = !s.enabled;
          notify(`${s.name} ${nextEnabled ? 'enabled' : 'disabled'}`);
          return { ...s, enabled: nextEnabled, updatedAt: Date.now() };
        })
      );
    },
    [notify]
  );

  const handleSaveSkill = useCallback(
    (draft: {
      id?: string;
      name: string;
      description: string;
      category: SkillCategory;
      instructions: string;
      enabled: boolean;
    }) => {
      const slug = slugifySkillName(draft.name);
      const now = Date.now();
      if (draft.id) {
        setSkills((prev) =>
          prev.map((s) =>
            s.id === draft.id
              ? {
                  ...s,
                  name: draft.name,
                  slug,
                  description: draft.description,
                  category: draft.category,
                  instructions: draft.instructions,
                  enabled: draft.enabled,
                  updatedAt: now,
                }
              : s
          )
        );
        notify(`Updated "${draft.name}"`);
      } else {
        const created: WorkspaceSkill = {
          id: `skill-${now}-${Math.random().toString(36).slice(2, 6)}`,
          name: draft.name,
          slug,
          description: draft.description,
          category: draft.category,
          instructions: draft.instructions,
          enabled: draft.enabled,
          builtIn: false,
          updatedAt: now,
        };
        setSkills((prev) => [created, ...prev]);
        notify(`Created skill "${draft.name}"`);
      }
    },
    [notify]
  );

  const handleDeleteSkill = useCallback(
    (skillId: string) => {
      setSkills((prev) => prev.filter((s) => s.id !== skillId));
      notify('Custom skill deleted');
    },
    [notify]
  );

  const handleResetDefaultSkills = useCallback(() => {
    const defaults = createDefaultSkills();
    setSkills((prev) => {
      const customSkills = prev.filter((s) => !s.builtIn);
      return [...defaults, ...customSkills];
    });
    notify('Built-in skills restored');
  }, [notify]);

  const handleExportAllData = () => {
    const blob = new Blob([JSON.stringify({ projects, threads, settings, skills }, null, 2)], {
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
    if (activeView !== 'chat') return;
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
  const showStudioPanel = activeView === 'chat' && Boolean(activeArtifact);

  return (
    <div
      onDragOver={(e) => {
        if (activeView === 'chat' && e.dataTransfer.types.includes('Files')) {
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
      {/* Left 3-State Sidebar: Expanded -> Mini Rail -> Hidden */}
      <Sidebar
        mode={sidebarMode}
        onCycleMode={cycleSidebarMode}
        onSetMode={setSidebarMode}
        activeView={activeView}
        projects={projects}
        activeProjectId={activeProjectId}
        threads={threads}
        activeThreadId={activeThreadId}
        theme={settings.theme}
        onSelectThread={handleSelectThread}
        onNewChat={handleNewChat}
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
          titleEpochByThreadRef.current.set(
            id,
            (titleEpochByThreadRef.current.get(id) ?? 0) + 1
          );
          setThreads((prev) =>
            prev.map((t) =>
              t.id === id ? { ...t, title: nextTitle, titleLockedByUser: true } : t
            )
          );
          notify('Chat renamed');
        }}
        onDeleteThread={handleDeleteThread}
        onCreateProject={handleCreateProject}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
        onMoveThreadToProject={handleMoveThreadToProject}
        enabledSkillCount={enabledSkills.length}
        onOpenSkills={() => setActiveView('skills')}
        onToggleTheme={() =>
          setSettings((prev) => ({
            ...prev,
            theme: prev.theme === 'dark' ? 'light' : 'dark',
          }))
        }
        onOpenSettings={() => setActiveView('settings')}
      />

      {/* Center Workspace Column + Full-Height Right Studio Panel (matching left sidebar height) */}
      <div ref={splitContainerRef} className="relative flex min-w-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Clean Minimalist Top Bar */}
          <header className="no-print flex h-14 shrink-0 items-center justify-between gap-4 border-b border-neutral-200/70 px-3 sm:px-5 dark:border-neutral-800/80">
            <div className="flex min-w-0 items-center gap-2">
              {/* 3-State Sidebar Trigger when Sidebar is Hidden */}
              {sidebarMode === 'hidden' && (
                <button
                  type="button"
                  onClick={cycleSidebarMode}
                  aria-label={getSidebarToggleMeta('hidden').label}
                  title={getSidebarToggleMeta('hidden').title}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                >
                  <SidebarStateIcon mode="hidden" className="h-[18px] w-[18px]" />
                </button>
              )}

              {/* Clean Breadcrumb: Luma / Page or Luma / Project / Thread */}
              <div className="flex min-w-0 items-center gap-2 text-sm">
                {activeView === 'chat' ? (
                  <>
                    <span className="font-semibold tracking-tight whitespace-nowrap text-neutral-900 dark:text-neutral-100">
                      Luma
                    </span>
                    {currentProject && (
                      <>
                        <span className="text-neutral-300 dark:text-neutral-700">/</span>
                        <span className="inline-flex max-w-[160px] items-center gap-1.5 truncate text-xs font-medium text-neutral-600 dark:text-neutral-300">
                          <Folder className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                          <span className="truncate">{currentProject.name}</span>
                        </span>
                      </>
                    )}
                    {activeThread && (
                      <>
                        <span className="hidden text-neutral-300 sm:inline dark:text-neutral-700">/</span>
                        <span className="hidden max-w-[260px] truncate text-xs text-neutral-500 sm:inline dark:text-neutral-400">
                          {activeThread.title}
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveView('chat')}
                      className="rounded-md font-semibold tracking-tight whitespace-nowrap text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                    >
                      Luma
                    </button>
                    <span className="text-neutral-300 dark:text-neutral-700">/</span>
                    <span className="font-medium whitespace-nowrap text-neutral-900 dark:text-neutral-100">
                      {activeView === 'skills' ? 'Skills' : 'Settings'}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {activeView !== 'chat' ? (
                <button
                  type="button"
                  onClick={() => setActiveView('chat')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-neutral-700 transition-colors hover:bg-neutral-50 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to chat</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleToggleTemporaryChat}
                    aria-label={isTemporaryMode ? 'Exit temporary chat' : 'Temporary chat'}
                    aria-pressed={isTemporaryMode}
                    title={isTemporaryMode ? 'Exit temporary chat' : 'Temporary chat (not saved)'}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                      isTemporaryMode
                        ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-700/30 dark:bg-teal-950/50 dark:text-teal-300 dark:ring-teal-400/40'
                        : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white'
                    }`}
                  >
                    <MessageSquareDashed className="h-[18px] w-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNewChat('chat', activeProjectId)}
                    aria-label="New chat"
                    title="New chat (⌘K)"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                  >
                    <Plus className="h-[18px] w-[18px]" />
                  </button>
                </>
              )}
            </div>
          </header>

          <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {activeView === 'settings' ? (
              <SettingsPage
                settings={settings}
                enabledSkillCount={enabledSkills.length}
                totalSkillCount={skills.length}
                onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
                onOpenSkills={() => setActiveView('skills')}
                onExportData={handleExportAllData}
                onResetDemoData={() => {
                  workspaceResetEpochRef.current += 1;
                  setProjects(createSeedProjects());
                  setThreads(createSeedThreads());
                  setActiveThreadId(null);
                  setActiveProjectId(null);
                  setActiveArtifactId(null);
                  setSourcesPanelState(null);
                  setActiveView('chat');
                  notify('Example projects & chats restored');
                }}
                onClearAllThreads={() => {
                  workspaceResetEpochRef.current += 1;
                  setThreads([]);
                  setActiveThreadId(null);
                  setActiveArtifactId(null);
                  setSourcesPanelState(null);
                  setActiveView('chat');
                  notify('All chats cleared');
                }}
              />
            ) : activeView === 'skills' ? (
              <SkillsPage
                skills={skills}
                onToggleSkill={handleToggleSkill}
                onSaveSkill={handleSaveSkill}
                onDeleteSkill={handleDeleteSkill}
                onResetDefaultSkills={handleResetDefaultSkills}
                onNotify={notify}
              />
            ) : isEmptyState ? (
              /* Clean Centered ChatGPT-Style Welcome Viewport */
              <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-10 sm:px-6">
                <div className="w-full max-w-[740px] space-y-7">
                  <div className="flex flex-col items-center text-center">
                    <div className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-2xl border border-neutral-200/90 bg-neutral-50 text-teal-700 dark:border-neutral-800 dark:bg-[#2A2A2A] dark:text-teal-400">
                      <LumaMark className="h-5 w-5" />
                    </div>
                    {isTemporaryMode ? (
                      <p className="mb-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                        Temporary chat · Not saved to sidebar history
                      </p>
                    ) : currentProject ? (
                      <div className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
                        <Folder className="h-3.5 w-3.5" />
                        <span>New chat in {currentProject.name}</span>
                        <button
                          type="button"
                          onClick={() => setActiveProjectId(null)}
                          aria-label="Clear active project"
                          className="rounded p-0.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ) : null}
                    <h1 className="text-3xl font-semibold tracking-tight text-balance text-neutral-900 sm:text-[2.125rem] dark:text-neutral-100">
                      What can I help with?
                    </h1>
                  </div>

                  <ChatComposer
                    value={composerValue}
                    onChange={setComposerValue}
                    toolMode={toolMode}
                    onToolModeChange={setToolMode}
                    model={settings.model}
                    onModelChange={(model) => setSettings((prev) => ({ ...prev, model }))}
                    reasoningMode={settings.reasoningMode}
                    onReasoningModeChange={(mode) =>
                      setSettings((prev) => ({ ...prev, reasoningMode: mode }))
                    }
                    responseTone={settings.responseTone}
                    onResponseToneChange={(tone) =>
                      setSettings((prev) => ({ ...prev, responseTone: tone }))
                    }
                    visualAspectRatio={visualAspectRatio}
                    onVisualAspectRatioChange={setVisualAspectRatio}
                    slideCount={slideCount}
                    onSlideCountChange={setSlideCount}
                    attachments={attachments}
                    onAddAttachments={(added) => setAttachments((prev) => [...prev, ...added])}
                    onRemoveAttachment={(id) =>
                      setAttachments((prev) => prev.filter((a) => a.id !== id))
                    }
                    skills={skills}
                    onToggleSkill={handleToggleSkill}
                    onOpenSkills={() => setActiveView('skills')}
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
                <div className="relative flex min-h-0 flex-1">
                  <div
                    ref={messagesScrollRef}
                    onScroll={handleMessagesScroll}
                    className="flex-1 overflow-y-auto"
                  >
                    <MessageList
                      messages={currentMessages}
                      isStreaming={isBusy}
                      activeArtifactId={activeArtifact?.id ?? null}
                      highlightedMessageId={highlightedMessageId}
                      expandedActivityById={expandedActivityById}
                      onToggleActivityExpanded={handleToggleActivityExpanded}
                      activeSourcesMessageId={activeSourcesMessage?.id ?? null}
                      onOpenSources={handleOpenSources}
                      onOpenArtifact={(art) => setActiveArtifactId(art.id)}
                      onRegenerate={handleRegenerate}
                      onEditUserMessage={handleEditUserMessage}
                      skippedPdfMessages={skippedPdfMessages}
                      onSkipSavedPdfs={handleSkipSavedPdfs}
                      onNotify={notify}
                    />
                    <div ref={messagesEndRef} />
                  </div>

                  {/* Vertical Dot Message Navigator for multi-turn conversations */}
                  <MessageDotNav
                    messages={currentMessages}
                    scrollContainerRef={messagesScrollRef}
                    onJumpToMessage={handleJumpToMessage}
                  />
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
                    model={settings.model}
                    onModelChange={(model) => setSettings((prev) => ({ ...prev, model }))}
                    reasoningMode={settings.reasoningMode}
                    onReasoningModeChange={(mode) =>
                      setSettings((prev) => ({ ...prev, reasoningMode: mode }))
                    }
                    responseTone={settings.responseTone}
                    onResponseToneChange={(tone) =>
                      setSettings((prev) => ({ ...prev, responseTone: tone }))
                    }
                    visualAspectRatio={visualAspectRatio}
                    onVisualAspectRatioChange={setVisualAspectRatio}
                    slideCount={slideCount}
                    onSlideCountChange={setSlideCount}
                    attachments={attachments}
                    onAddAttachments={(added) => setAttachments((prev) => [...prev, ...added])}
                    onRemoveAttachment={(id) =>
                      setAttachments((prev) => prev.filter((a) => a.id !== id))
                    }
                    skills={skills}
                    onToggleSkill={handleToggleSkill}
                    onOpenSkills={() => setActiveView('skills')}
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
        </div>

        {/* Full-Height Drag-to-Resize Studio Divider (Desktop lg+) */}
        {showStudioPanel && (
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
            className="group relative z-10 -mr-1 hidden h-full w-2 shrink-0 cursor-col-resize items-center justify-center bg-transparent transition-colors focus-visible:outline-2 focus-visible:outline-teal-700 lg:flex"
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

        {/* Full-Height Interactive Studio Right Panel (Image, PPT, HTML, Docs + Annotations) */}
        {showStudioPanel && activeArtifact && (
          <StudioPanel
            artifact={activeArtifact}
            widthPercent={studioWidthPercent}
            onUpdateArtifact={handleUpdateArtifact}
            onClose={() => setActiveArtifactId(null)}
            onRefineDocument={handleRefineDocument}
            onIterateVisual={handleIterateVisual}
            onSendCommentsToChat={handleSendCommentsToChat}
            onInsertCommentsToComposer={handleInsertCommentsToComposer}
            onNotify={notify}
            isRefining={isRefiningStudio}
          />
        )}

        {activeView === 'chat' &&
          activeSourcesMessage &&
          (activeSourcesMessage.references?.length ?? 0) > 0 && (
            <SourcesPanel
              references={activeSourcesMessage.references!}
              searchQueries={activeSourcesMessage.searchQueries}
              highlightedSourceId={sourcesPanelState?.highlightedSourceId ?? null}
              forceDrawer={showStudioPanel}
              onHighlightSource={(id) =>
                setSourcesPanelState((prev) =>
                  prev ? { ...prev, highlightedSourceId: id } : null
                )
              }
              onClose={() => setSourcesPanelState(null)}
            />
          )}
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
              PNG, JPG, WebP, GIF, TXT, Markdown, CSV, or JSON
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
    </div>
  );
}
