import { useState } from 'react';
import {
  ArrowRight,
  Database,
  Download,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ChatModelId, ResponseTone, UserSettings } from '../types/chat';

type SettingsSection = 'general' | 'personalization' | 'data';

interface SettingsPageProps {
  settings: UserSettings;
  enabledSkillCount: number;
  totalSkillCount: number;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onOpenSkills: () => void;
  onExportData: () => void;
  onResetDemoData: () => void;
  onClearAllThreads: () => void;
}

const SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  icon: typeof SlidersHorizontal;
}> = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'personalization', label: 'Personalization', icon: Sparkles },
  { id: 'data', label: 'Data controls', icon: Database },
];

export function SettingsPage({
  settings,
  enabledSkillCount,
  totalSkillCount,
  onUpdateSettings,
  onOpenSkills,
  onExportData,
  onResetDemoData,
  onClearAllThreads,
}: SettingsPageProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>('general');

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
        {/* Page Heading */}
        <div className="border-b border-neutral-200/80 pb-6 dark:border-neutral-800">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            Settings
          </h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Configure appearance, personalization, and local workspace data.
          </p>
        </div>

        {/* ChatGPT-style Two-Column Settings Layout */}
        <div className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
          {/* Section Navigation */}
          <nav
            aria-label="Settings sections"
            className="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0"
          >
            {SECTIONS.map((section) => {
              const Icon = section.icon;
              const isActive = activeSection === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setActiveSection(section.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                    isActive
                      ? 'bg-neutral-100 text-neutral-950 dark:bg-neutral-800 dark:text-white'
                      : 'text-neutral-600 hover:bg-neutral-100/70 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800/60 dark:hover:text-neutral-100'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-neutral-400 dark:text-neutral-500'
                    }`}
                  />
                  <span>{section.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Active Section Content */}
          <div className="min-w-0">
            {activeSection === 'general' && (
              <section aria-labelledby="settings-general-heading">
                <h2
                  id="settings-general-heading"
                  className="pb-3 text-base font-semibold text-neutral-900 dark:text-neutral-100"
                >
                  General
                </h2>

                <div className="divide-y divide-neutral-200/80 border-t border-neutral-200/80 dark:divide-neutral-800 dark:border-neutral-800">
                  {/* Appearance */}
                  <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        Appearance
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        Choose a calm light or dark surface for Luma
                      </p>
                    </div>
                    <div className="inline-flex w-fit shrink-0 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
                      {(['light', 'dark'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => onUpdateSettings({ theme: t })}
                          aria-pressed={settings.theme === t}
                          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap capitalize transition-colors ${
                            settings.theme === t
                              ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2F2F2F] dark:text-white'
                              : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Writing style */}
                  <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        Writing style
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        Controls default answer length and level of detail
                      </p>
                    </div>
                    <div className="inline-flex w-fit shrink-0 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
                      {(['concise', 'balanced', 'detailed'] as ResponseTone[]).map((tone) => (
                        <button
                          key={tone}
                          type="button"
                          onClick={() => onUpdateSettings({ responseTone: tone })}
                          aria-pressed={settings.responseTone === tone}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap capitalize transition-colors ${
                            settings.responseTone === tone
                              ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2F2F2F] dark:text-white'
                              : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                          }`}
                        >
                          {tone}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Active model */}
                  <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        Active model
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        Choose between luna (LLM_API_KEY) and Gemini (GEMINI_API_KEY in Settings &gt;
                        Secrets)
                      </p>
                    </div>
                    <div className="inline-flex w-fit shrink-0 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
                      {(
                        [
                          { id: 'luna', label: 'luna' },
                          { id: 'gemini', label: 'Gemini' },
                        ] as Array<{ id: ChatModelId; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ model: opt.id })}
                          aria-pressed={settings.model === opt.id}
                          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                            settings.model === opt.id
                              ? 'bg-white text-neutral-900 shadow-xs dark:bg-[#2F2F2F] dark:text-white'
                              : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Automatic chat titles + privacy notice */}
                  <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 pr-4">
                      <p
                        id="auto-generate-titles-label"
                        className="text-sm font-medium text-neutral-900 dark:text-neutral-100"
                      >
                        Automatic chat titles
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                        When enabled, AI title generation may send a short conversation excerpt to
                        the selected provider once per new chat. Turn off to keep titles local-only
                        using your first prompt; manually renamed chats are never overwritten.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoGenerateTitles}
                      aria-labelledby="auto-generate-titles-label"
                      onClick={() =>
                        onUpdateSettings({ autoGenerateTitles: !settings.autoGenerateTitles })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                        settings.autoGenerateTitles
                          ? 'border-teal-700 bg-teal-700 dark:border-teal-500 dark:bg-teal-500'
                          : 'border-neutral-300 bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          settings.autoGenerateTitles ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {activeSection === 'personalization' && (
              <section aria-labelledby="settings-personalization-heading">
                <h2
                  id="settings-personalization-heading"
                  className="pb-3 text-base font-semibold text-neutral-900 dark:text-neutral-100"
                >
                  Personalization
                </h2>

                <div className="divide-y divide-neutral-200/80 border-t border-neutral-200/80 dark:divide-neutral-800 dark:border-neutral-800">
                  {/* Custom Instructions */}
                  <div className="py-5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="custom-instructions-input"
                        className="block text-sm font-medium text-neutral-900 dark:text-neutral-100"
                      >
                        Custom instructions
                      </label>
                      <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                        {settings.customInstructions.length} chars
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                      Optional persistent context Luma keeps in mind across every conversation — your
                      role, preferred formatting, tone, or domain conventions.
                    </p>
                    <textarea
                      id="custom-instructions-input"
                      rows={6}
                      value={settings.customInstructions}
                      onChange={(e) => onUpdateSettings({ customInstructions: e.target.value })}
                      placeholder="e.g., Prefer plain English, structured bullet summaries, TypeScript examples, and metric units."
                      className="mt-3 w-full rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 text-sm leading-relaxed text-neutral-900 placeholder-neutral-400 transition-colors focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#191919] dark:text-neutral-100 dark:focus:bg-[#191919]"
                    />
                  </div>

                  {/* Link to Skills Page */}
                  <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        Reusable skills
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        {enabledSkillCount} of {totalSkillCount} active · Manage modular SKILL.md
                        playbooks applied to chat responses
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenSkills}
                      className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-xl border border-neutral-200 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-neutral-800 transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
                    >
                      <span>Open Skills</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {activeSection === 'data' && (
              <section aria-labelledby="settings-data-heading">
                <h2
                  id="settings-data-heading"
                  className="pb-3 text-base font-semibold text-neutral-900 dark:text-neutral-100"
                >
                  Data controls
                </h2>

                <div className="divide-y divide-neutral-200/80 border-t border-neutral-200/80 dark:divide-neutral-800 dark:border-neutral-800">
                  {/* Export Data */}
                  <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        Export workspace data
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        Download all conversations, projects, skills, and preferences as JSON
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onExportData}
                      className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-xl border border-neutral-200 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-neutral-700 transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export JSON</span>
                    </button>
                  </div>

                  {/* Restore Examples */}
                  <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        Restore example workspace
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        Reload sample projects and demo threads in your local browser storage
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onResetDemoData}
                      className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-xl border border-neutral-200 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-neutral-700 transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restore examples</span>
                    </button>
                  </div>

                  {/* Clear All Chats */}
                  <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        Delete all chats
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        Permanently clear conversation history stored in this browser
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onClearAllThreads}
                      className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-xl border border-red-200 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear all chats</span>
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
