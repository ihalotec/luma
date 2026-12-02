import { useEffect } from 'react';
import { Download, RotateCcw, Trash2, X } from 'lucide-react';
import type { ReasoningMode, ResponseTone, UserSettings } from '../types/chat';

interface SettingsModalProps {
  open: boolean;
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onExportData: () => void;
  onResetDemoData: () => void;
  onClearAllThreads: () => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  settings,
  onUpdateSettings,
  onExportData,
  onResetDemoData,
  onClearAllThreads,
  onClose,
}: SettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-[#242424]">
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <h2 id="settings-modal-title" className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-5 overflow-y-auto px-5 py-5 text-sm">
          {/* Appearance */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-neutral-900 dark:text-neutral-100">Appearance</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Choose a calm light or dark surface
              </p>
            </div>
            <div className="flex rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
              {(['light', 'dark'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: t })}
                  aria-pressed={settings.theme === t}
                  className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors ${
                    settings.theme === t
                      ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#323232] dark:text-white'
                      : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Default Model */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-neutral-900 dark:text-neutral-100">Default model</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Instant for speed, Auto for everyday tasks, Thinking for deeper analysis
              </p>
            </div>
            <div className="flex rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
              {(
                [
                  { id: 'instant' as ReasoningMode, label: 'Instant' },
                  { id: 'fast' as ReasoningMode, label: 'Auto' },
                  { id: 'deep' as ReasoningMode, label: 'Thinking' },
                ]
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onUpdateSettings({ reasoningMode: mode.id })}
                  aria-pressed={settings.reasoningMode === mode.id}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    settings.reasoningMode === mode.id
                      ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#323232] dark:text-white'
                      : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          {/* Default Tone */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-neutral-900 dark:text-neutral-100">Writing style</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Controls default answer length and detail
              </p>
            </div>
            <div className="flex rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
              {(['concise', 'balanced', 'detailed'] as ResponseTone[]).map((tone) => (
                <button
                  key={tone}
                  type="button"
                  onClick={() => onUpdateSettings({ responseTone: tone })}
                  aria-pressed={settings.responseTone === tone}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                    settings.responseTone === tone
                      ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#323232] dark:text-white'
                      : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                  }`}
                >
                  {tone}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Instructions */}
          <div>
            <label
              htmlFor="custom-instructions-input"
              className="block font-medium text-neutral-900 dark:text-neutral-100"
            >
              Custom instructions
            </label>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              Optional context Luma keeps in mind across chats (role, tone, formatting preferences)
            </p>
            <textarea
              id="custom-instructions-input"
              rows={3}
              value={settings.customInstructions}
              onChange={(e) => onUpdateSettings({ customInstructions: e.target.value })}
              placeholder="e.g., Prefer plain English, bullet summaries, and metric units."
              className="mt-2 w-full rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#1C1C1C] dark:text-neutral-100 dark:focus:bg-[#1C1C1C]"
            />
          </div>

          {/* Data Management */}
          <div className="border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <p className="font-medium text-neutral-900 dark:text-neutral-100">Workspace data</p>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              Conversations are stored locally in your browser
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onExportData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={onResetDemoData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore examples</span>
              </button>
              <button
                type="button"
                onClick={onClearAllThreads}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear all chats</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
