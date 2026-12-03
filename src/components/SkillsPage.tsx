import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SkillCategory, WorkspaceSkill } from '../types/chat';
import { formatSkillMarkdown, parseSkillMarkdown, slugifySkillName } from '../utils/chatLogic';

interface SkillsPageProps {
  skills: WorkspaceSkill[];
  onToggleSkill: (skillId: string) => void;
  onSaveSkill: (draft: {
    id?: string;
    name: string;
    description: string;
    category: SkillCategory;
    instructions: string;
    enabled: boolean;
  }) => void;
  onDeleteSkill: (skillId: string) => void;
  onResetDefaultSkills: () => void;
  onNotify: (message: string) => void;
}

const MAX_SKILL_FILE_BYTES = 256 * 1024;

const CATEGORY_LABELS: Record<'all' | SkillCategory, string> = {
  all: 'All',
  engineering: 'Engineering',
  design: 'Design',
  analysis: 'Analysis',
  writing: 'Writing',
  custom: 'Custom',
};

const CATEGORIES: Array<'all' | SkillCategory> = [
  'all',
  'engineering',
  'design',
  'analysis',
  'writing',
  'custom',
];

export function SkillsPage({
  skills,
  onToggleSkill,
  onSaveSkill,
  onDeleteSkill,
  onResetDefaultSkills,
  onNotify,
}: SkillsPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | SkillCategory>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  const [draftName, setDraftName] = useState('');
  const [draftCategory, setDraftCategory] = useState<SkillCategory>('custom');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftInstructions, setDraftInstructions] = useState('');
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEditorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsEditorOpen(false);
        setFormError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditorOpen]);

  const activeCount = useMemo(() => skills.filter((s) => s.enabled).length, [skills]);

  const filteredSkills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return skills.filter((skill) => {
      if (selectedCategory !== 'all' && skill.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        skill.name.toLowerCase().includes(q) ||
        skill.slug.toLowerCase().includes(q) ||
        skill.description.toLowerCase().includes(q) ||
        skill.instructions.toLowerCase().includes(q)
      );
    });
  }, [skills, searchQuery, selectedCategory]);

  const openCreateForm = () => {
    setEditingId(null);
    setDraftName('');
    setDraftCategory('custom');
    setDraftDescription('');
    setDraftInstructions('');
    setDraftEnabled(true);
    setFormError(null);
    setIsEditorOpen(true);
  };

  const openEditForm = (skill: WorkspaceSkill) => {
    setEditingId(skill.id);
    setDraftName(skill.name);
    setDraftCategory(skill.category);
    setDraftDescription(skill.description);
    setDraftInstructions(skill.instructions);
    setDraftEnabled(skill.enabled);
    setFormError(null);
    setIsEditorOpen(true);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draftName.trim();
    const cleanInstructions = draftInstructions.trim();
    const cleanDesc = draftDescription.trim();

    if (!cleanName) {
      setFormError('Skill name is required.');
      return;
    }
    if (!cleanInstructions) {
      setFormError('Instructions cannot be empty.');
      return;
    }

    onSaveSkill({
      id: editingId ?? undefined,
      name: cleanName,
      description: cleanDesc || cleanInstructions.split('\n')[0].slice(0, 140),
      category: draftCategory,
      instructions: cleanInstructions,
      enabled: draftEnabled,
    });
    setIsEditorOpen(false);
    setFormError(null);
  };

  const handleImportMarkdown = async (file: File) => {
    if (file.size <= 0) {
      onNotify(`"${file.name}" is empty.`);
      return;
    }
    if (file.size > MAX_SKILL_FILE_BYTES) {
      onNotify(`"${file.name}" exceeds the 256 KB skill file limit.`);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.md') && !lower.endsWith('.markdown') && !lower.endsWith('.txt')) {
      onNotify('Please import a .md, .markdown, or .txt SKILL.md file.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseSkillMarkdown(text, file.name);
      if (!parsed.instructions.trim()) {
        onNotify('Imported file had no skill instructions.');
        return;
      }
      onSaveSkill({
        name: parsed.name,
        description: parsed.description,
        category: 'custom',
        instructions: parsed.instructions,
        enabled: true,
      });
      onNotify(`Imported skill "${parsed.name}"`);
    } catch {
      onNotify(`Could not read "${file.name}".`);
    }
  };

  const handleDownloadSkill = (skill: WorkspaceSkill) => {
    const md = formatSkillMarkdown(skill);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${skill.slug || slugifySkillName(skill.name)}.SKILL.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(`Downloaded ${skill.slug}.SKILL.md`);
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void handleImportMarkdown(file);
              e.target.value = '';
            }
          }}
        />

        {isEditorOpen ? (
          /* Full-Page Skill Create / Edit View */
          <div className="mx-auto max-w-2xl">
            <button
              type="button"
              onClick={() => {
                setIsEditorOpen(false);
                setFormError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg py-1 text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to skills</span>
            </button>

            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-200/80 pb-5 dark:border-neutral-800">
              <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                {editingId ? 'Edit skill' : 'Create custom skill'}
              </h1>
              <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
                /{slugifySkillName(draftName || 'custom-skill')}
              </span>
            </div>

            <form onSubmit={handleSubmitForm} className="mt-6 space-y-5 text-sm">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="skill-name-input"
                    className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
                  >
                    Skill name
                  </label>
                  <input
                    id="skill-name-input"
                    type="text"
                    maxLength={64}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="e.g., API Spec Reviewer"
                    autoFocus
                    className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-sm text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#191919] dark:text-neutral-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="skill-category-select"
                    className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
                  >
                    Category
                  </label>
                  <select
                    id="skill-category-select"
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value as SkillCategory)}
                    className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#191919] dark:text-neutral-100"
                  >
                    <option value="engineering">Engineering</option>
                    <option value="design">Design</option>
                    <option value="analysis">Analysis</option>
                    <option value="writing">Writing</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="skill-description-input"
                  className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
                >
                  Short description
                </label>
                <input
                  id="skill-description-input"
                  type="text"
                  maxLength={180}
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value)}
                  placeholder="When should Luma apply this skill?"
                  className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-sm text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#191919] dark:text-neutral-100"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="skill-instructions-input"
                    className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
                  >
                    Instructions (Markdown / SKILL.md body)
                  </label>
                  <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                    {draftInstructions.length}/2400
                  </span>
                </div>
                <textarea
                  id="skill-instructions-input"
                  rows={10}
                  maxLength={2400}
                  value={draftInstructions}
                  onChange={(e) => setDraftInstructions(e.target.value)}
                  placeholder="Write concise rules, output format standards, checklists, or domain guidelines..."
                  className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 font-mono text-xs leading-relaxed text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#191919] dark:text-neutral-100"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-neutral-200/80 pt-5 dark:border-neutral-800">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  <input
                    type="checkbox"
                    checked={draftEnabled}
                    onChange={(e) => setDraftEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-neutral-300 text-teal-700 focus:ring-teal-700"
                  />
                  <span>Enable immediately for chat</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditorOpen(false);
                      setFormError(null);
                    }}
                    className="rounded-xl border border-neutral-200 px-4 py-2 text-xs font-medium whitespace-nowrap text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Save skill</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        ) : (
          /* Full-Page Skills Library View */
          <>
            {/* Header Row */}
            <div className="flex flex-col gap-4 border-b border-neutral-200/80 pb-6 sm:flex-row sm:items-end sm:justify-between dark:border-neutral-800">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                  Skills
                </h1>
                <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                  <span className="tabular-nums">
                    {activeCount} of {skills.length} active
                  </span>{' '}
                  · Applied automatically to chat responses
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-neutral-700 transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import .md</span>
                </button>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New skill</span>
                </button>
              </div>
            </div>

            {/* Search & Category Filter Toolbar */}
            <div className="mt-5 flex flex-col gap-3 border-b border-neutral-200/80 pb-5 sm:flex-row sm:items-center sm:justify-between dark:border-neutral-800">
              <div className="relative flex-1 sm:max-w-xs">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-neutral-400"
                />
                <label htmlFor="skills-search-input" className="sr-only">
                  Search skills
                </label>
                <input
                  id="skills-search-input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search skills..."
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 py-2 pr-8 pl-9 text-sm text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#191919] dark:text-neutral-100"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear skill search"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div
                className="flex flex-wrap items-center gap-1"
                role="tablist"
                aria-label="Skill categories"
              >
                {CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSelectedCategory(cat)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                          : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Flat Scannable Skills List */}
            {filteredSkills.length === 0 ? (
              <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-neutral-200 py-14 text-center dark:border-neutral-800">
                <Sparkles className="mb-2.5 h-5 w-5 text-neutral-400" />
                <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
                  No matching skills
                </p>
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  Try another search term or create a custom skill.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-neutral-200/80 dark:divide-neutral-800">
                {filteredSkills.map((skill) => (
                  <article key={skill.id} className="py-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <h2 className="text-[15px] font-semibold text-neutral-900 dark:text-neutral-100">
                            {skill.name}
                          </h2>
                          <span className="text-xs text-neutral-500 dark:text-neutral-400">
                            {CATEGORY_LABELS[skill.category]} ·{' '}
                            <span className="font-mono text-[11px]">/{skill.slug}</span>
                          </span>
                          {skill.enabled && (
                            <span className="text-xs font-medium text-teal-700 dark:text-teal-400">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                          {skill.description}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditForm(skill)}
                          aria-label={`Edit skill ${skill.name}`}
                          title="Edit skill"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadSkill(skill)}
                          aria-label={`Export skill ${skill.name} as SKILL.md`}
                          title="Export SKILL.md"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {!skill.builtIn && (
                          <button
                            type="button"
                            onClick={() => onDeleteSkill(skill.id)}
                            aria-label={`Delete skill ${skill.name}`}
                            title="Delete custom skill"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-red-50 hover:text-red-700 dark:text-neutral-400 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={skill.enabled}
                          aria-label={`${skill.enabled ? 'Disable' : 'Enable'} skill ${skill.name}`}
                          onClick={() => onToggleSkill(skill.id)}
                          className={`relative ml-1.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                            skill.enabled
                              ? 'bg-teal-700 dark:bg-teal-500'
                              : 'bg-neutral-300 dark:bg-neutral-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                              skill.enabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 rounded-xl bg-neutral-50 px-3.5 py-2.5 dark:bg-[#191919]">
                      <p className="line-clamp-2 font-mono text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                        {skill.instructions}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {/* Footer Actions */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200/80 pt-5 text-xs dark:border-neutral-800">
              <button
                type="button"
                onClick={onResetDefaultSkills}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore built-in skills</span>
              </button>
              <span className="text-neutral-400 dark:text-neutral-500">
                Supports portable SKILL.md frontmatter
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
