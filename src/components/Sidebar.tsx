import { useMemo, useState } from 'react';
import {
  Check,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Moon,
  PanelLeftClose,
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
import type { ChatThread, ToolMode } from '../types/chat';
import { filterThreads, groupThreadsByRecency } from '../utils/chatLogic';

interface SidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  onCollapseDesktop: () => void;
  threads: ChatThread[];
  activeThreadId: string | null;
  activeToolMode: ToolMode;
  theme: 'light' | 'dark';
  onSelectThread: (threadId: string) => void;
  onNewChat: (toolMode?: ToolMode) => void;
  onSelectTool: (toolMode: ToolMode) => void;
  onTogglePin: (threadId: string) => void;
  onRenameThread: (threadId: string, nextTitle: string) => void;
  onDeleteThread: (threadId: string) => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

const TOOL_ITEMS: Array<{ id: ToolMode; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'doc', label: 'Write Doc', icon: FileText },
  { id: 'slides', label: 'Design Slides', icon: Presentation },
  { id: 'visual', label: 'Create Visual', icon: ImageIcon },
];

export function Sidebar({
  open,
  onCloseMobile,
  onCollapseDesktop,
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
  onToggleTheme,
  onOpenSettings,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const groupedThreads = useMemo(() => {
    const filtered = filterThreads(threads, searchQuery);
    return groupThreadsByRecency(filtered);
  }, [threads, searchQuery]);

  const startRename = (thread: ChatThread) => {
    setEditingId(thread.id);
    setEditValue(thread.title);
  };

  const commitRename = (threadId: string) => {
    const trimmed = editValue.trim();
    if (trimmed) {
      onRenameThread(threadId, trimmed);
    }
    setEditingId(null);
    setEditValue('');
  };

  const sidebarContent = (
    <aside
      aria-label="Workspace navigation"
      className="flex h-full w-[264px] shrink-0 flex-col border-r border-neutral-200/80 bg-[#F9F9F9] text-neutral-800 dark:border-neutral-800 dark:bg-[#171717] dark:text-neutral-200"
    >
      {/* Top sidebar row (ChatGPT-style clean icon controls, no duplicate wordmark) */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={() => {
            onCollapseDesktop();
            onCloseMobile();
          }}
          aria-label="Close sidebar"
          title="Close sidebar"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
        >
          <PanelLeftClose className="h-[18px] w-[18px]" />
        </button>

        <button
          type="button"
          onClick={() => {
            onNewChat('chat');
            onCloseMobile();
          }}
          aria-label="Start new chat"
          title="New chat (⌘K)"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
        >
          <Plus className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* Primary New Chat + Search */}
      <div className="space-y-2 px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewChat('chat');
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-neutral-900 transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-800 dark:bg-[#212121] dark:text-neutral-100 dark:hover:bg-neutral-800/80"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <span>New chat</span>
          </span>
          <span className="font-mono text-[11px] text-neutral-400 dark:text-neutral-500">⌘K</span>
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

      {/* Essential Tools (minimalist, clutter-free) */}
      <nav aria-label="General tools" className="border-b border-neutral-200/70 px-3 pb-3 dark:border-neutral-800/80">
        <p className="px-2 pb-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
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
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                  isSelected
                    ? 'bg-neutral-200/85 font-medium text-neutral-950 dark:bg-neutral-800 dark:text-white'
                    : 'text-neutral-700 hover:bg-neutral-200/50 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${isSelected ? 'text-teal-700 dark:text-teal-400' : 'text-neutral-500 dark:text-neutral-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Scrollable Conversation History */}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        {groupedThreads.length === 0 ? (
          <div className="px-2 py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            {searchQuery ? 'No matching chats found.' : 'Your conversations will appear here.'}
          </div>
        ) : (
          <div className="space-y-4">
            {groupedThreads.map((group) => (
              <div key={group.label}>
                <p className="px-2 pb-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  {group.label}
                </p>
                <ul className="space-y-0.5">
                  {group.threads.map((thread) => {
                    const isActive = thread.id === activeThreadId;
                    const isEditing = editingId === thread.id;

                    return (
                      <li key={thread.id} className="group relative">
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
                                if (e.key === 'Escape') {
                                  setEditingId(null);
                                }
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
                              className="min-w-0 flex-1 truncate px-2.5 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                            >
                              {thread.title}
                            </button>

                            <div className="flex shrink-0 items-center pr-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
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
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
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

  return (
    <>
      {/* Desktop sidebar */}
      {open && <div className="hidden h-full md:block">{sidebarContent}</div>}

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
