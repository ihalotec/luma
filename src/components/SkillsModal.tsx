import { useEffect, useMemo, useRef, useState } from 'react';
import {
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

interface SkillsModalProps {
  open: boolean;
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
  onClose: () => void;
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

export function SkillsModal({
  open,
  skills,
  onToggleSkill,
  onSaveSkill,
  onDeleteSkill,
  onResetDefaultSkills,
  onNotify,
  onClose,
}: SkillsModalProps) {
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
    if (!open) {
      setIsEditorOpen(false);
      setFormError(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEditorOpen) {
          setIsEditorOpen(false);
          setFormError(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isEditorOpen, onClose]);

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

  if (!open) return null;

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
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="skills-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-[#242424]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="skills-modal-title"
                className="text-base font-semibold text-neutral-900 dark:text-neutral-100"
              >
                Skills Library
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {activeCount} of {skills.length} active · Applied automatically to chat responses
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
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

            {!isEditorOpen && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import .md</span>
                </button>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New skill</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close skills library"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {isEditorOpen ? (
          <form onSubmit={handleSubmitForm} className="flex-1 space-y-4 overflow-y-auto px-5 py-5 text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {editingId ? 'Edit skill' : 'Create custom skill'}
              </h3>
              <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                slug: {slugifySkillName(draftName || 'custom-skill')}
              </span>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#1C1C1C] dark:text-neutral-100"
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
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#1C1C1C] dark:text-neutral-100"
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
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#1C1C1C] dark:text-neutral-100"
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
                rows={8}
                maxLength={2400}
                value={draftInstructions}
                onChange={(e) => setDraftInstructions(e.target.value)}
                placeholder="Write concise rules, output format standards, checklists, or domain guidelines..."
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-neutral-50 p-3 font-mono text-xs leading-relaxed text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#1C1C1C] dark:text-neutral-100"
              />
            </div>

            <div className="flex items-center justify-between border-t border-neutral-200 pt-4 dark:border-neutral-800">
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
                  className="rounded-lg border border-neutral-200 px-3.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Save skill</span>
                </button>
              </div>
            </div>
          </form>
        ) : (
          <>
            {/* Search & Category Filter Bar */}
            <div className="flex flex-col gap-3 border-b border-neutral-200/80 px-5 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-neutral-800">
              <div className="relative flex-1 sm:max-w-xs">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400"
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
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 py-1.5 pr-8 pl-8 text-xs text-neutral-900 placeholder-neutral-400 focus:border-teal-700 focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-[#1C1C1C] dark:text-neutral-100"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear skill search"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Skill categories">
                {CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSelectedCategory(cat)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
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

            {/* Skill Cards List */}
            <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
              {filteredSkills.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-neutral-200 py-10 text-center dark:border-neutral-800">
                  <Sparkles className="mb-2 h-5 w-5 text-neutral-400" />
                  <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                    No matching skills
                  </p>
                  <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                    Try another search term or create a custom skill.
                  </p>
                </div>
              ) : (
                filteredSkills.map((skill) => (
                  <div
                    key={skill.id}
                    className={`rounded-2xl border p-4 transition-colors ${
                      skill.enabled
                        ? 'border-teal-700/35 bg-teal-50/30 dark:border-teal-500/35 dark:bg-teal-950/15'
                        : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#1E1E1E]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                            {skill.name}
                          </h3>
                          <span className="rounded-md border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 font-mono text-[10px] text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                            {CATEGORY_LABELS[skill.category]}
                          </span>
                          <span className="font-mono text-[11px] text-neutral-400 dark:text-neutral-500">
                            /{skill.slug}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                          {skill.description}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditForm(skill)}
                          aria-label={`Edit skill ${skill.name}`}
                          title="Edit skill"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadSkill(skill)}
                          aria-label={`Export skill ${skill.name} as SKILL.md`}
                          title="Export SKILL.md"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {!skill.builtIn && (
                          <button
                            type="button"
                            onClick={() => onDeleteSkill(skill.id)}
                            aria-label={`Delete skill ${skill.name}`}
                            title="Delete custom skill"
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-500 hover:bg-red-50 hover:text-red-700 dark:text-neutral-400 dark:hover:bg-red-950/50 dark:hover:text-red-400"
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
                          className={`relative ml-1 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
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

                    <div className="mt-2.5 rounded-xl bg-neutral-50 px-3 py-2 dark:bg-[#171717]">
                      <p className="line-clamp-2 font-mono text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                        {skill.instructions}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-neutral-200 px-5 py-3 text-xs dark:border-neutral-800">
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
