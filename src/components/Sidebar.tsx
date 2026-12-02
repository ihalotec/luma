import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Presentation,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatThread, ProjectColor, ProjectFolder, ToolMode } from '../types/chat';
import {
  filterThreads,
  groupThreadsByRecency,
  partitionThreadsByProject,
} from '../utils/chatLogic';

interface SidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  onCollapseDesktop: () => void;
  onExpandDesktop: () => void;
  projects: ProjectFolder[];
  activeProjectId: string | null;
  threads: ChatThread[];
  activeThreadId: string | null;
  activeToolMode: ToolMode;
  theme: 'light' | 'dark';
  onSelectThread: (threadId: string) => void;
  onNewChat: (toolMode?: ToolMode, projectId?: string | null) => void;
  onSelectTool: (toolMode: ToolMode) => void;
  onTogglePin: (threadId: string) => void;
  onRenameThread: (threadId: string, nextTitle: string) => void;
  onDeleteThread: (threadId: string) => void;
  onCreateProject: (name: string, color: ProjectColor) => void;
  onRenameProject: (projectId: string, nextName: string) => void;
  onDeleteProject: (projectId: string) => void;
  onMoveThreadToProject: (threadId: string, projectId: string | null) => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

const TOOL_ITEMS: Array<{ id: ToolMode; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'visual', label: 'Create Image', icon: ImageIcon },
  { id: 'slides', label: 'Design PPT', icon: Presentation },
  { id: 'html', label: 'Build HTML', icon: Code2 },
  { id: 'doc', label: 'Write Doc', icon: FileText },
];

const PROJECT_COLOR_STYLES: Record<ProjectColor, { icon: string; swatch: string; label: string }> = {
  teal: { icon: 'text-teal-700 dark:text-teal-400', swatch: 'bg-teal-600', label: 'Teal' },
  amber: { icon: 'text-amber-600 dark:text-amber-400', swatch: 'bg-amber-500', label: 'Amber' },
  slate: { icon: 'text-slate-600 dark:text-slate-400', swatch: 'bg-slate-500', label: 'Slate' },
  rose: { icon: 'text-rose-600 dark:text-rose-400', swatch: 'bg-rose-500', label: 'Rose' },
  indigo: { icon: 'text-indigo-600 dark:text-indigo-400', swatch: 'bg-indigo-500', label: 'Indigo' },
};

const PROJECT_COLOR_KEYS: ProjectColor[] = ['teal', 'amber', 'indigo', 'rose', 'slate'];

export function Sidebar({
  open,
  onCloseMobile,
  onCollapseDesktop,
  onExpandDesktop,
  projects,
  activeProjectId,
  threads,
  activeThreadId,
  activeToolMode,
  theme,
  onSelectThread,
  onNewChat,
  onSelectTool,
  onTogglePin,
  onRenameThread,
  onDeleteThread,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onMoveThreadToProject,
  onToggleTheme,
  onOpenSettings,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const p of projects) init[p.id] = true;
    return init;
  });
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectColor, setNewProjectColor] = useState<ProjectColor>('teal');

  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editProjectValue, setEditProjectValue] = useState('');

  const [moveMenuThreadId, setMoveMenuThreadId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const moveMenuRef = useRef<HTMLDivElement | null>(null);

  // Close move-to-project menu on outside click or Escape
  useEffect(() => {
    if (!moveMenuThreadId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moveMenuRef.current && !moveMenuRef.current.contains(e.target as Node)) {
        setMoveMenuThreadId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoveMenuThreadId(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moveMenuThreadId]);

  const filteredThreads = useMemo(
    () => filterThreads(threads, searchQuery),
    [threads, searchQuery]
  );

  const { byProject, ungrouped } = useMemo(() => {
    const validIds = new Set(projects.map((p) => p.id));
    return partitionThreadsByProject(filteredThreads, validIds);
  }, [filteredThreads, projects]);

  const groupedUngrouped = useMemo(() => groupThreadsByRecency(ungrouped), [ungrouped]);

  const startRename = (thread: ChatThread) => {
    setEditingId(thread.id);
    setEditValue(thread.title);
    setMoveMenuThreadId(null);
  };

  const commitRename = (threadId: string) => {
    const trimmed = editValue.trim();
    if (trimmed) {
      onRenameThread(threadId, trimmed);
    }
    setEditingId(null);
    setEditValue('');
  };

  const commitCreateProject = () => {
    const trimmed = newProjectName.trim();
    if (trimmed) {
      onCreateProject(trimmed, newProjectColor);
    }
    setCreatingProject(false);
    setNewProjectName('');
    setNewProjectColor('teal');
  };

  const commitRenameProject = (projectId: string) => {
    const trimmed = editProjectValue.trim();
    if (trimmed) {
      onRenameProject(projectId, trimmed);
    }
    setEditingProjectId(null);
    setEditProjectValue('');
  };

  const toggleProjectExpanded = (projectId: string) => {
    setExpandedProjects((prev) => ({
      ...prev,
      [projectId]: !(prev[projectId] ?? true),
    }));
  };

  const renderThreadRow = (thread: ChatThread, nested = false) => {
    const isActive = thread.id === activeThreadId;
    const isEditing = editingId === thread.id;
    const isMoveOpen = moveMenuThreadId === thread.id;

    return (
      <li
        key={thread.id}
        draggable={!isEditing}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/luma-thread-id', thread.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        className="group relative"
      >
        {isEditing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitRename(thread.id);
            }}
            className="flex items-center gap-1 rounded-lg bg-white px-2 py-1 ring-1 ring-neutral-300 dark:bg-[#212121] dark:ring-neutral-700"
          >
            <label htmlFor={`rename-${thread.id}`} className="sr-only">
              Rename conversation
            </label>
            <input
              id={`rename-${thread.id}`}
              type="text"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEditingId(null);
              }}
              className="min-w-0 flex-1 bg-transparent text-sm text-neutral-900 focus:outline-none dark:text-neutral-100"
            />
            <button
              type="submit"
              aria-label={`Save name for ${thread.title}`}
              className="rounded p-1 text-teal-700 hover:bg-neutral-100 dark:text-teal-400 dark:hover:bg-neutral-800"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <div
            className={`flex items-center rounded-lg transition-colors ${
              isActive
                ? 'bg-neutral-200/85 text-neutral-950 dark:bg-neutral-800 dark:text-white'
                : 'text-neutral-700 hover:bg-neutral-200/50 dark:text-neutral-300 dark:hover:bg-neutral-800/60'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onSelectThread(thread.id);
                onCloseMobile();
              }}
              className={`min-w-0 flex-1 truncate py-1.5 text-left text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                nested ? 'pr-1 pl-2.5' : 'px-2.5'
              }`}
            >
              {thread.title}
            </button>

            <div
              className={`flex shrink-0 items-center pr-1 transition-opacity ${
                isMoveOpen
                  ? 'opacity-100'
                  : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
              }`}
            >
              <button
                type="button"
                onClick={() => setMoveMenuThreadId((prev) => (prev === thread.id ? null : thread.id))}
                aria-label={`Move ${thread.title} to project`}
                aria-expanded={isMoveOpen}
                title="Move to project"
                className="rounded p-1 text-neutral-500 hover:bg-neutral-300/60 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
              >
                <FolderInput className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onTogglePin(thread.id)}
                aria-label={thread.pinned ? `Unpin ${thread.title}` : `Pin ${thread.title}`}
                title={thread.pinned ? 'Unpin' : 'Pin'}
                className="rounded p-1 text-neutral-500 hover:bg-neutral-300/60 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
              >
                {thread.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => startRename(thread)}
                aria-label={`Rename ${thread.title}`}
                title="Rename"
                className="rounded p-1 text-neutral-500 hover:bg-neutral-300/60 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteThread(thread.id)}
                aria-label={`Delete ${thread.title}`}
                title="Delete"
                className="rounded p-1 text-neutral-500 hover:bg-red-100 hover:text-red-700 dark:text-neutral-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Compact Move-to-Project Popover */}
        {isMoveOpen && (
          <div
            ref={moveMenuRef}
            role="menu"
            aria-label="Move chat to project"
            className="absolute top-full right-1 z-40 mt-1 w-48 overflow-hidden rounded-xl border border-neutral-200 bg-white p-1 shadow-lg dark:border-neutral-700 dark:bg-[#262626]"
          >
            <p className="px-2 py-1 text-[11px] font-medium text-neutral-400">Move to project</p>
            {projects.map((proj) => {
              const current = thread.projectId === proj.id;
              const style = PROJECT_COLOR_STYLES[proj.color] ?? PROJECT_COLOR_STYLES.teal;
              return (
                <button
                  key={proj.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onMoveThreadToProject(thread.id, proj.id);
                    setExpandedProjects((prev) => ({ ...prev, [proj.id]: true }));
                    setMoveMenuThreadId(null);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-neutral-700 transition-colors hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-700"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Folder className={`h-3.5 w-3.5 shrink-0 ${style.icon}`} />
                    <span className="truncate">{proj.name}</span>
                  </span>
                  {current && <Check className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />}
                </button>
              );
            })}
            {thread.projectId && (
              <>
                <div className="my-1 h-px bg-neutral-100 dark:bg-neutral-700" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onMoveThreadToProject(thread.id, null);
                    setMoveMenuThreadId(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Remove from project</span>
                </button>
              </>
            )}
            <div className="my-1 h-px bg-neutral-100 dark:bg-neutral-700" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMoveMenuThreadId(null);
                setCreatingProject(true);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-teal-700 transition-colors hover:bg-neutral-100 dark:text-teal-400 dark:hover:bg-neutral-700"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>New project...</span>
            </button>
          </div>
        )}
      </li>
    );
  };

  const sidebarContent = (
    <aside
      aria-label="Workspace navigation"
      className="flex h-full w-[268px] shrink-0 flex-col border-r border-neutral-200/80 bg-[#F9F9F9] text-neutral-800 dark:border-neutral-800 dark:bg-[#171717] dark:text-neutral-200"
    >
      {/* Top sidebar row */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={() => {
            onNewChat('chat', null);
            onCloseMobile();
          }}
          aria-label="Luma home — start new chat"
          className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold tracking-tight text-neutral-900 transition-colors hover:bg-neutral-200/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
        >
          <span className="inline-flex h-5 w-5 items-center justify-center text-teal-700 dark:text-teal-400">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-[18px] w-[18px]">
              <rect x="3" y="3" width="18" height="18" rx="6" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="12" cy="12" r="3.5" fill="currentColor" />
            </svg>
          </span>
          <span>Luma</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onCollapseDesktop();
            onCloseMobile();
          }}
          aria-label="Collapse sidebar"
          title="Collapse sidebar (⌘B)"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <PanelLeftClose className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* Primary New Chat + Search */}
      <div className="space-y-2 px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewChat('chat', null);
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between rounded-xl border border-neutral-200/90 bg-white px-3 py-2 text-sm font-medium text-neutral-900 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:border-neutral-300 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-800 dark:bg-[#212121] dark:text-neutral-100 dark:hover:border-neutral-700 dark:hover:bg-neutral-800/80"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <span>New chat</span>
          </span>
          <kbd className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
            ⌘K
          </kbd>
        </button>

        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400"
          />
          <label htmlFor="sidebar-chat-search" className="sr-only">
            Search conversations
          </label>
          <input
            id="sidebar-chat-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats..."
            className="w-full rounded-xl border border-transparent bg-neutral-200/55 py-1.5 pr-8 pl-8 text-sm text-neutral-900 placeholder-neutral-500 transition-colors focus:border-neutral-300 focus:bg-white focus:outline-none dark:bg-neutral-800/70 dark:text-neutral-100 dark:placeholder-neutral-400 dark:focus:border-neutral-700 dark:focus:bg-[#212121]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Essential Tools */}
      <nav aria-label="General tools" className="border-b border-neutral-200/70 px-3 pb-2.5 dark:border-neutral-800/80">
        <p className="px-2 pb-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
          Tools
        </p>
        <div className="space-y-0.5">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const isSelected = activeToolMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTool(item.id);
                  onCloseMobile();
                }}
                aria-pressed={isSelected}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                  isSelected
                    ? 'bg-neutral-200/85 font-medium text-neutral-950 dark:bg-neutral-800 dark:text-white'
                    : 'text-neutral-700 hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isSelected ? 'text-teal-700 dark:text-teal-400' : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Scrollable Projects + Conversation History */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {/* Projects Folders Section */}
        <section aria-label="Projects">
          <div className="mb-1.5 flex items-center justify-between px-2">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Projects
            </p>
            <button
              type="button"
              onClick={() => setCreatingProject((prev) => !prev)}
              aria-label="New project folder"
              title="New project folder"
              className="flex h-6 w-6 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {creatingProject && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitCreateProject();
              }}
              className="mb-2 space-y-2 rounded-xl border border-neutral-200 bg-white p-2.5 shadow-xs dark:border-neutral-700 dark:bg-[#212121]"
            >
              <label htmlFor="new-project-name" className="sr-only">
                Project folder name
              </label>
              <input
                id="new-project-name"
                type="text"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder="Project name..."
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setCreatingProject(false);
                    setNewProjectName('');
                  }
                }}
                className="w-full rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-xs text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#171717] dark:text-neutral-100"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Folder color">
                  {PROJECT_COLOR_KEYS.map((colorKey) => {
                    const style = PROJECT_COLOR_STYLES[colorKey];
                    const selected = newProjectColor === colorKey;
                    return (
                      <button
                        key={colorKey}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={style.label}
                        onClick={() => setNewProjectColor(colorKey)}
                        className={`h-4 w-4 rounded-full transition-transform ${style.swatch} ${
                          selected ? 'scale-110 ring-2 ring-neutral-900 ring-offset-1 dark:ring-white dark:ring-offset-[#212121]' : 'opacity-70 hover:opacity-100'
                        }`}
                      />
                    );
                  })}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingProject(false);
                      setNewProjectName('');
                    }}
                    className="rounded-md px-2 py-1 text-[11px] font-medium text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newProjectName.trim()}
                    className="rounded-md bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-neutral-700 disabled:opacity-40 dark:bg-white dark:text-neutral-950"
                  >
                    Create
                  </button>
                </div>
              </div>
            </form>
          )}

          {projects.length === 0 ? (
            <button
              type="button"
              onClick={() => setCreatingProject(true)}
              className="flex w-full items-center gap-2 rounded-lg border border-dashed border-neutral-300/90 px-2.5 py-2 text-xs text-neutral-500 transition-colors hover:border-neutral-400 hover:text-neutral-800 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-600 dark:hover:text-neutral-200"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Create a project folder</span>
            </button>
          ) : (
            <div className="space-y-1">
              {projects.map((project) => {
                const projectThreads = byProject[project.id] ?? [];
                const isExpanded = searchQuery ? projectThreads.length > 0 : (expandedProjects[project.id] ?? true);
                const isEditingProj = editingProjectId === project.id;
                const isDragOver = dragOverTarget === project.id;
                const isProjectActive = activeProjectId === project.id && !activeThreadId;
                const colorStyle = PROJECT_COLOR_STYLES[project.color] ?? PROJECT_COLOR_STYLES.teal;

                return (
                  <div
                    key={project.id}
                    onDragOver={(e) => {
                      if (e.dataTransfer.types.includes('text/luma-thread-id')) {
                        e.preventDefault();
                        setDragOverTarget(project.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverTarget === project.id) setDragOverTarget(null);
                    }}
                    onDrop={(e) => {
                      const threadId = e.dataTransfer.getData('text/luma-thread-id');
                      setDragOverTarget(null);
                      if (threadId) {
                        e.preventDefault();
                        onMoveThreadToProject(threadId, project.id);
                        setExpandedProjects((prev) => ({ ...prev, [project.id]: true }));
                      }
                    }}
                    className={`rounded-xl transition-colors ${
                      isDragOver
                        ? 'bg-teal-50/80 ring-1 ring-teal-600 dark:bg-teal-950/40 dark:ring-teal-400'
                        : ''
                    }`}
                  >
                    {isEditingProj ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitRenameProject(project.id);
                        }}
                        className="flex items-center gap-1 rounded-lg bg-white px-2 py-1 ring-1 ring-neutral-300 dark:bg-[#212121] dark:ring-neutral-700"
                      >
                        <label htmlFor={`rename-proj-${project.id}`} className="sr-only">
                          Rename project
                        </label>
                        <input
                          id={`rename-proj-${project.id}`}
                          type="text"
                          value={editProjectValue}
                          onChange={(e) => setEditProjectValue(e.target.value)}
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setEditingProjectId(null);
                          }}
                          className="min-w-0 flex-1 bg-transparent text-xs font-medium text-neutral-900 focus:outline-none dark:text-neutral-100"
                        />
                        <button
                          type="submit"
                          aria-label={`Save project ${project.name}`}
                          className="rounded p-1 text-teal-700 hover:bg-neutral-100 dark:text-teal-400 dark:hover:bg-neutral-800"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <div
                        className={`group flex items-center rounded-lg transition-colors ${
                          isProjectActive
                            ? 'bg-neutral-200/85 text-neutral-950 dark:bg-neutral-800 dark:text-white'
                            : 'text-neutral-800 hover:bg-neutral-200/50 dark:text-neutral-200 dark:hover:bg-neutral-800/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleProjectExpanded(project.id)}
                          aria-expanded={isExpanded}
                          aria-label={`${isExpanded ? 'Collapse' : 'Expand'} project ${project.name}`}
                          className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1.5 text-left text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-teal-700"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                          )}
                          {isExpanded ? (
                            <FolderOpen className={`h-4 w-4 shrink-0 ${colorStyle.icon}`} />
                          ) : (
                            <Folder className={`h-4 w-4 shrink-0 ${colorStyle.icon}`} />
                          )}
                          <span className="truncate">{project.name}</span>
                          <span className="ml-auto font-mono text-[11px] font-normal text-neutral-400 tabular-nums group-hover:hidden">
                            {projectThreads.length}
                          </span>
                        </button>

                        <div className="hidden shrink-0 items-center pr-1 group-focus-within:flex group-hover:flex">
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedProjects((prev) => ({ ...prev, [project.id]: true }));
                              onNewChat('chat', project.id);
                              onCloseMobile();
                            }}
                            aria-label={`New chat in ${project.name}`}
                            title={`New chat in ${project.name}`}
                            className="rounded p-1 text-neutral-500 hover:bg-neutral-300/60 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProjectId(project.id);
                              setEditProjectValue(project.name);
                            }}
                            aria-label={`Rename project ${project.name}`}
                            title="Rename project"
                            className="rounded p-1 text-neutral-500 hover:bg-neutral-300/60 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteProject(project.id)}
                            aria-label={`Delete project ${project.name}`}
                            title="Delete folder (keeps chats)"
                            className="rounded p-1 text-neutral-500 hover:bg-red-100 hover:text-red-700 dark:text-neutral-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}

                    {isExpanded && (
                      <div className="mt-0.5 ml-3.5 border-l border-neutral-200/80 pl-2 dark:border-neutral-800">
                        {projectThreads.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              onNewChat('chat', project.id);
                              onCloseMobile();
                            }}
                            className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-neutral-400 transition-colors hover:bg-neutral-200/40 hover:text-neutral-700 dark:text-neutral-500 dark:hover:bg-neutral-800/40 dark:hover:text-neutral-300"
                          >
                            + Start first chat
                          </button>
                        ) : (
                          <ul className="space-y-0.5">
                            {projectThreads.map((t) => renderThreadRow(t, true))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Ungrouped Conversation History (also drop target to ungroup) */}
        <section
          aria-label="Chats"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('text/luma-thread-id')) {
              e.preventDefault();
              setDragOverTarget('ungrouped');
            }
          }}
          onDragLeave={() => {
            if (dragOverTarget === 'ungrouped') setDragOverTarget(null);
          }}
          onDrop={(e) => {
            const threadId = e.dataTransfer.getData('text/luma-thread-id');
            setDragOverTarget(null);
            if (threadId) {
              e.preventDefault();
              onMoveThreadToProject(threadId, null);
            }
          }}
          className={`rounded-xl transition-colors ${
            dragOverTarget === 'ungrouped'
              ? 'bg-neutral-200/50 ring-1 ring-neutral-400 dark:bg-neutral-800/60 dark:ring-neutral-600'
              : ''
          }`}
        >
          {groupedUngrouped.length === 0 ? (
            <div className="px-2 py-4 text-center text-xs text-neutral-400 dark:text-neutral-500">
              {searchQuery
                ? 'No matching chats found.'
                : threads.length > 0
                  ? 'All chats are organized in projects.'
                  : 'Your conversations will appear here.'}
            </div>
          ) : (
            <div className="space-y-4">
              {groupedUngrouped.map((group) => (
                <div key={group.label}>
                  <p className="px-2 pb-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    {group.label}
                  </p>
                  <ul className="space-y-0.5">
                    {group.threads.map((thread) => renderThreadRow(thread, false))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Minimal Bottom Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-neutral-200/80 px-3 py-2.5 dark:border-neutral-800">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-200/70 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          aria-label="Open workspace settings"
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-200/70 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Settings className="h-4 w-4" />
          <span>Settings</span>
        </button>
      </div>
    </aside>
  );

  const miniRail = (
    <aside
      aria-label="Collapsed workspace navigation"
      className="hidden h-full w-[58px] shrink-0 flex-col items-center justify-between border-r border-neutral-200/80 bg-[#F9F9F9] py-3 text-neutral-600 md:flex dark:border-neutral-800 dark:bg-[#171717] dark:text-neutral-400"
    >
      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={onExpandDesktop}
          aria-label="Expand sidebar"
          title="Expand sidebar (⌘B)"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-neutral-600 transition-colors hover:bg-neutral-200/75 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <PanelLeftOpen className="h-[18px] w-[18px]" />
        </button>

        <button
          type="button"
          onClick={() => onNewChat('chat', null)}
          aria-label="New chat"
          title="New chat (⌘K)"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-neutral-200/90 bg-white text-neutral-700 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-800 dark:bg-[#212121] dark:text-neutral-200 dark:hover:border-neutral-700 dark:hover:bg-neutral-800"
        >
          <Plus className="h-[17px] w-[17px]" />
        </button>

        <button
          type="button"
          onClick={onExpandDesktop}
          aria-label="Search chats"
          title="Search chats"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-neutral-500 transition-colors hover:bg-neutral-200/75 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Search className="h-[17px] w-[17px]" />
        </button>

        <button
          type="button"
          onClick={onExpandDesktop}
          aria-label="Browse project folders"
          title={`Projects (${projects.length})`}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-neutral-500 transition-colors hover:bg-neutral-200/75 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Folder className="h-[17px] w-[17px]" />
        </button>

        <div className="my-1.5 h-px w-6 bg-neutral-200 dark:bg-neutral-800" aria-hidden="true" />

        <nav aria-label="Collapsed tools" className="flex flex-col items-center gap-1">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const isSelected = activeToolMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTool(item.id)}
                aria-label={item.label}
                aria-pressed={isSelected}
                title={item.label}
                className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                  isSelected
                    ? 'bg-neutral-200/90 text-teal-700 dark:bg-neutral-800 dark:text-teal-400'
                    : 'text-neutral-500 hover:bg-neutral-200/60 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white'
                }`}
              >
                <Icon className="h-[17px] w-[17px]" />
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-neutral-500 transition-colors hover:bg-neutral-200/75 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          {theme === 'dark' ? <Sun className="h-[17px] w-[17px]" /> : <Moon className="h-[17px] w-[17px]" />}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open workspace settings"
          title="Settings"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-neutral-500 transition-colors hover:bg-neutral-200/75 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Settings className="h-[17px] w-[17px]" />
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop sidebar: expanded full sidebar or compact mini icon rail */}
      {open ? <div className="hidden h-full md:block">{sidebarContent}</div> : miniRail}

      {/* Mobile slide-over drawer */}
      {open && (
        <div className="fixed inset-0 z-40 flex md:hidden" role="presentation">
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
          />
          <div className="relative z-10 h-full shadow-xl">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
