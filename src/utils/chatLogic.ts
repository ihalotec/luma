import type {
  ActivityStep,
  ActivityStepStatus,
  ArtifactComment,
  Attachment,
  ChatMessage,
  ChatThread,
  CitationSupport,
  PromptTemplate,
  SearchReference,
  SidebarMode,
  SlideDeckArtifact,
  SlideItem,
  StudioArtifact,
  ToolMode,
} from '../types/chat';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_DOC_MIME_TYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;

export function isPdfAttachment(name: string, mimeType: string): boolean {
  return (
    mimeType.trim().toLowerCase().split(';', 1)[0].trim() === 'application/pdf' ||
    /\.pdf$/i.test(name.trim())
  );
}

// Creates a request-only copy. The original saved messages and attachment bytes stay unchanged.
export function excludeSkippedPdfs(
  messages: ChatMessage[],
  skippedMessageIds: ReadonlySet<string>
): ChatMessage[] {
  return messages.map((message) =>
    message.attachments && skippedMessageIds.has(message.id)
      ? {
          ...message,
          attachments: message.attachments.filter((file) => !isPdfAttachment(file.name, file.mimeType)),
        }
      : message
  );
}

export interface AttachmentValidationResult {
  valid: boolean;
  kind?: 'image' | 'document';
  error?: string;
}

export function validateFileForAttachment(
  file: { name: string; type: string; size: number },
  existingCount: number
): AttachmentValidationResult {
  if (existingCount >= MAX_ATTACHMENTS_PER_MESSAGE) {
    return {
      valid: false,
      error: `You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`,
    };
  }

  if (file.size <= 0) {
    return { valid: false, error: `"${file.name}" is empty.` };
  }

  if (file.size > MAX_ATTACHMENT_BYTES) {
    return {
      valid: false,
      error: `"${file.name}" exceeds the 10 MB size limit.`,
    };
  }

  if (isPdfAttachment(file.name, file.type)) {
    return {
      valid: false,
      error: 'PDF attachments are not supported. Attach the text as TXT or Markdown instead.',
    };
  }

  const normalizedType = normalizeMimeType(file.type, file.name);
  if (ALLOWED_IMAGE_MIME_TYPES.has(normalizedType)) {
    return { valid: true, kind: 'image' };
  }

  if (ALLOWED_DOC_MIME_TYPES.has(normalizedType)) {
    return { valid: true, kind: 'document' };
  }

  return {
    valid: false,
    error: `Unsupported file type for "${file.name}". Use PNG, JPG, WebP, GIF, TXT, MD, CSV, or JSON.`,
  };
}

export function normalizeMimeType(mimeType: string, fileName: string): string {
  if (mimeType && (ALLOWED_IMAGE_MIME_TYPES.has(mimeType) || ALLOWED_DOC_MIME_TYPES.has(mimeType))) {
    return mimeType;
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return mimeType || 'application/octet-stream';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function generateThreadTitle(prompt: string, attachments?: Attachment[], toolMode?: ToolMode): string {
  const cleaned = prompt
    .replace(/\s+/g, ' ')
    .replace(/^\/\w+\s*/, '')
    .trim();

  if (cleaned.length > 0) {
    const truncated = cleaned.length > 48 ? `${cleaned.slice(0, 45).trimEnd()}...` : cleaned;
    return truncated.charAt(0).toUpperCase() + truncated.slice(1);
  }

  if (attachments && attachments.length > 0) {
    return `Review: ${attachments[0].name.slice(0, 36)}`;
  }

  switch (toolMode) {
    case 'doc':
      return 'New Document';
    case 'slides':
      return 'New Presentation';
    case 'visual':
      return 'New Image';
    case 'html':
      return 'New HTML Page';
    default:
      return 'New Conversation';
  }
}

export interface ThreadGroup {
  label: string;
  threads: ChatThread[];
}

export function groupThreadsByRecency(threads: ChatThread[], now: number = Date.now()): ThreadGroup[] {
  const pinned: ChatThread[] = [];
  const today: ChatThread[] = [];
  const yesterday: ChatThread[] = [];
  const previous7Days: ChatThread[] = [];
  const older: ChatThread[] = [];

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const yesterdayMs = todayMs - 24 * 60 * 60 * 1000;
  const sevenDaysMs = todayMs - 7 * 24 * 60 * 60 * 1000;

  const sorted = [...threads].sort((a, b) => b.updatedAt - a.updatedAt);

  for (const thread of sorted) {
    if (thread.pinned) {
      pinned.push(thread);
      continue;
    }
    if (thread.updatedAt >= todayMs) {
      today.push(thread);
    } else if (thread.updatedAt >= yesterdayMs) {
      yesterday.push(thread);
    } else if (thread.updatedAt >= sevenDaysMs) {
      previous7Days.push(thread);
    } else {
      older.push(thread);
    }
  }

  const groups: ThreadGroup[] = [];
  if (pinned.length > 0) groups.push({ label: 'Pinned', threads: pinned });
  if (today.length > 0) groups.push({ label: 'Today', threads: today });
  if (yesterday.length > 0) groups.push({ label: 'Yesterday', threads: yesterday });
  if (previous7Days.length > 0) groups.push({ label: 'Previous 7 days', threads: previous7Days });
  if (older.length > 0) groups.push({ label: 'Older', threads: older });
  return groups;
}

export function filterThreads(threads: ChatThread[], query: string): ChatThread[] {
  const q = query.trim().toLowerCase();
  if (!q) return threads;
  return threads.filter((thread) => {
    if (thread.title.toLowerCase().includes(q)) return true;
    return thread.messages.some((m) => m.content.toLowerCase().includes(q));
  });
}

export function partitionThreadsByProject(
  threads: ChatThread[],
  validProjectIds: Set<string>
): { byProject: Record<string, ChatThread[]>; ungrouped: ChatThread[] } {
  const byProject: Record<string, ChatThread[]> = {};
  const ungrouped: ChatThread[] = [];

  const sorted = [...threads].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  for (const thread of sorted) {
    if (thread.projectId && validProjectIds.has(thread.projectId)) {
      if (!byProject[thread.projectId]) byProject[thread.projectId] = [];
      byProject[thread.projectId].push(thread);
    } else {
      ungrouped.push(thread);
    }
  }

  return { byProject, ungrouped };
}

export function formatArtifactCommentsForChat(
  artifact: StudioArtifact,
  comments: ArtifactComment[]
): string {
  const open = comments.filter((c) => !c.resolved && c.body.trim().length > 0);
  if (open.length === 0) return '';

  const typeLabel =
    artifact.type === 'slides'
      ? 'PPT deck'
      : artifact.type === 'visual'
        ? 'image'
        : artifact.type === 'html'
          ? 'HTML page'
          : 'document';

  const lines = open.map((comment, idx) => {
    const coords =
      typeof comment.x === 'number' && typeof comment.y === 'number'
        ? ` at (${Math.round(comment.x)}%, ${Math.round(comment.y)}%)`
        : '';
    const excerptPart = comment.excerpt ? ` — "${comment.excerpt.slice(0, 120)}"` : '';
    return `${idx + 1}. [${comment.targetLabel}${coords}${excerptPart}]: ${comment.body.trim()}`;
  });

  return `Please update the ${typeLabel} "${artifact.title}" based on these ${open.length} review comment${open.length === 1 ? '' : 's'}:\n\n${lines.join('\n')}`;
}

export function computeDocumentStats(markdown: string): {
  words: number;
  characters: number;
  readingMinutes: number;
} {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_`>~-]/g, ' ')
    .trim();
  const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  const characters = markdown.length;
  const readingMinutes = Math.max(1, Math.ceil(words / 220));
  return { words, characters, readingMinutes };
}

export function reorderSlides(slides: SlideItem[], fromIndex: number, toIndex: number): SlideItem[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= slides.length ||
    toIndex >= slides.length ||
    fromIndex === toIndex
  ) {
    return slides;
  }
  const next = [...slides];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function createBlankSlide(index: number): SlideItem {
  return {
    id: `slide-${Date.now()}-${index}`,
    layout: 'bullets',
    title: `Key Point ${index + 1}`,
    subtitle: 'Supporting context',
    bullets: [
      'First key insight or takeaway',
      'Supporting evidence or data point',
      'Recommended next step',
    ],
    speakerNotes: 'Add talking points for this slide.',
  };
}

export function validateSlideDeck(deck: SlideDeckArtifact): boolean {
  return Boolean(deck && deck.title.trim().length > 0 && Array.isArray(deck.slides) && deck.slides.length > 0);
}

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: 'tpl-summary',
    command: '/summarize',
    title: 'Summarize notes or doc',
    description: 'Turn messy notes or an attached file into key takeaways and action items',
    toolMode: 'chat',
    prompt: 'Summarize the attached document or text below into: 1) Executive takeaway, 2) Key points, and 3) Action items with owners.\n\n',
  },
  {
    id: 'tpl-visual',
    command: '/image',
    title: 'Create an image or diagram',
    description: 'Design a crisp vector illustration, flowchart, or poster (.svg / .png)',
    toolMode: 'visual',
    prompt: 'Create a minimalist editorial vector illustration of ',
  },
  {
    id: 'tpl-ppt',
    command: '/ppt',
    title: 'Design a PPT presentation',
    description: 'Generate a 6-slide presentation ready for live preview and .pptx export',
    toolMode: 'slides',
    prompt: 'Design a clean 6-slide presentation deck about ',
  },
  {
    id: 'tpl-html',
    command: '/html',
    title: 'Build an interactive HTML page',
    description: 'Generate a live interactive webpage, prototype, or calculator (.html)',
    toolMode: 'html',
    prompt: 'Build a clean, interactive single-page HTML layout for ',
  },
  {
    id: 'tpl-brief',
    command: '/doc',
    title: 'Draft a structured document',
    description: 'Create an editable project brief, memo, or proposal (.docx / .md)',
    toolMode: 'doc',
    prompt: 'Write a clear, structured project brief for ',
  },
  {
    id: 'tpl-photo',
    command: '/analyze',
    title: 'Analyze photo or table',
    description: 'Extract text, numbers, or visual insights from an uploaded image',
    toolMode: 'chat',
    prompt: 'Analyze the attached image carefully. Extract all key text/details and highlight what stands out.',
  },
];

export function matchPromptTemplates(input: string): PromptTemplate[] {
  const trimmed = input.trim();
  if (!trimmed.startsWith('/')) return [];
  const query = trimmed.toLowerCase();
  return PROMPT_TEMPLATES.filter(
    (tpl) =>
      tpl.command.toLowerCase().startsWith(query) ||
      tpl.title.toLowerCase().includes(query.slice(1))
  );
}

/** Cycles the 3-state sidebar like ChatGPT: Full -> Mini Rail -> Hidden -> Full */
export function getNextSidebarMode(current: SidebarMode): SidebarMode {
  if (current === 'expanded') return 'mini';
  if (current === 'mini') return 'hidden';
  return 'expanded';
}

export interface UserTurnNavItem {
  id: string;
  turnNumber: number;
  preview: string;
  fullText: string;
  createdAt: number;
}

/** Extracts user turns with clean concise preview labels for the vertical dot message navigator */
export function extractUserTurns(messages: ChatMessage[]): UserTurnNavItem[] {
  const turns: UserTurnNavItem[] = [];
  let turnNumber = 0;

  for (const msg of messages) {
    if (msg.role !== 'user') continue;
    turnNumber += 1;
    const cleaned = msg.content.replace(/\s+/g, ' ').trim();
    const fallback =
      msg.attachments && msg.attachments.length > 0
        ? `Attached ${msg.attachments[0].name}`
        : `Message ${turnNumber}`;
    const fullText = cleaned || fallback;
    const preview = fullText.length > 96 ? `${fullText.slice(0, 93).trimEnd()}...` : fullText;

    turns.push({
      id: msg.id,
      turnNumber,
      preview,
      fullText,
      createdAt: msg.createdAt,
    });
  }

  return turns;
}

export function slugifySkillName(input: string): string {
  const slug = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'custom-skill';
}

/** Parses a SKILL.md file with optional YAML frontmatter (`name`, `description`) into skill fields */
export function parseSkillMarkdown(
  rawText: string,
  fallbackName = 'Imported Skill'
): { name: string; slug: string; description: string; instructions: string } {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const frontmatterMatch = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);

  let name = fallbackName.replace(/\.(md|markdown|txt)$/i, '').trim() || 'Imported Skill';
  let description = '';
  let body = normalized;

  if (frontmatterMatch) {
    const fm = frontmatterMatch[1];
    body = frontmatterMatch[2].trim();

    const nameMatch = /^name:\s*(.+)$/im.exec(fm);
    if (nameMatch) {
      name = nameMatch[1].trim().replace(/^["']|["']$/g, '');
    }
    const descMatch = /^description:\s*(.+)$/im.exec(fm);
    if (descMatch) {
      description = descMatch[1].trim().replace(/^["']|["']$/g, '');
    }
  } else {
    const headingMatch = /^#\s+(.+)$/m.exec(normalized);
    if (headingMatch) {
      name = headingMatch[1].trim();
    }
  }

  if (!description) {
    const lines = body
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('```'));
    const bodyLine = lines.find((l) => !/^#+\s/.test(l)) ?? lines[0];
    const cleanLine = bodyLine ? bodyLine.replace(/^#+\s*/, '').trim() : '';
    description = cleanLine ? cleanLine.slice(0, 140) : 'Custom markdown skill instructions.';
  }

  return {
    name: name.slice(0, 64),
    slug: slugifySkillName(name),
    description: description.slice(0, 180),
    instructions: body.slice(0, 8000),
  };
}

/** Formats a skill into portable SKILL.md format with YAML frontmatter */
export function formatSkillMarkdown(skill: {
  name: string;
  slug: string;
  description: string;
  instructions: string;
}): string {
  const safeDesc = skill.description.replace(/\n+/g, ' ').replace(/"/g, "'");
  return `---\nname: ${skill.slug || slugifySkillName(skill.name)}\ndescription: "${safeDesc}"\n---\n\n# ${skill.name}\n\n${skill.instructions.trim()}\n`;
}

/** Cleans an AI-generated conversation title into a crisp, single-line sidebar title */
export function sanitizeConversationTitle(raw: string, fallback = 'New Conversation'): string {
  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0) ?? '';

  cleaned = cleaned
    .replace(/^[-*#>\s]+/, '')
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .replace(/^title\s*:\s*/i, '')
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.!?:;,\s]+$/, '')
    .trim();

  if (!cleaned) {
    return fallback;
  }

  const bounded = cleaned.length > 56 ? `${cleaned.slice(0, 53).trimEnd()}...` : cleaned;
  return bounded.charAt(0).toUpperCase() + bounded.slice(1);
}

/** Decides whether a thread should receive an automatic AI-generated conversation title */
export function shouldAutoRenameThread(
  thread: Pick<ChatThread, 'title' | 'titleLockedByUser' | 'titleAutoGenerated' | 'messages'>,
  autoGenerateTitles = true
): boolean {
  if (!autoGenerateTitles) return false;
  if (thread.titleLockedByUser) return false;
  if (thread.titleAutoGenerated) return false;
  const userMessages = thread.messages.filter(
    (m) => m.role === 'user' && (m.content.trim().length > 0 || (m.attachments?.length ?? 0) > 0)
  );
  if (userMessages.length === 0) return false;
  return true;
}

/** Summarizes recent conversation turns so Studio tools understand short follow-ups like "create prototype" */
export function buildConversationContextSummary(messages: ChatMessage[], maxTurns = 6): string {
  const relevant = messages
    .filter((m) => !m.error && (m.content.trim().length > 0 || Boolean(m.artifact)))
    .slice(-maxTurns);

  if (relevant.length === 0) return '';

  return relevant
    .map((m) => {
      const speaker = m.role === 'user' ? 'User' : 'Assistant';
      const body = m.content.trim().slice(0, 1200);
      const artifactNote = m.artifact ? ` [Artifact: ${m.artifact.type} — ${m.artifact.title}]` : '';
      return `${speaker}: ${body}${artifactNote}`.trim();
    })
    .join('\n\n')
    .slice(0, 5000);
}

/** Inserts or updates a live Perplexity-style activity step in order */
export function upsertActivityStep(
  existing: ActivityStep[] | undefined,
  incoming: ActivityStep
): ActivityStep[] {
  const steps = existing ? [...existing] : [];
  const idx = steps.findIndex((step) => step.id === incoming.id);
  if (idx === -1) {
    steps.push(incoming);
    return steps;
  }
  const prev = steps[idx];
  const mergedQueries =
    incoming.queries && incoming.queries.length > 0
      ? Array.from(new Set([...(prev.queries ?? []), ...incoming.queries]))
      : prev.queries;
  steps[idx] = {
    ...prev,
    ...incoming,
    queries: mergedQueries,
  };
  return steps;
}

/** Transitions any running activity steps to an explicit terminal outcome without falsely marking interrupted/stopped/failed work as done */
export function finalizeActivitySteps(
  existing: ActivityStep[] | undefined,
  terminalStatus: Exclude<ActivityStepStatus, 'running'> = 'done'
): ActivityStep[] | undefined {
  if (!existing || existing.length === 0) return existing;
  return existing.map((step) =>
    step.status === 'running' ? { ...step, status: terminalStatus } : step
  );
}

/** Marks any remaining running activity steps as done when a response succeeds */
export function completeRunningActivitySteps(
  existing: ActivityStep[] | undefined
): ActivityStep[] | undefined {
  return finalizeActivitySteps(existing, 'done');
}

export interface ClaimCitationInsertion {
  offset: number;
  references: SearchReference[];
}

function normalizeUrlKey(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function resolveReferencesForSupport(
  support: CitationSupport,
  references: SearchReference[]
): SearchReference[] {
  if (!references || references.length === 0) return [];

  const refById = new Map<string, SearchReference>();
  const refByUrl = new Map<string, SearchReference>();
  for (const ref of references) {
    if (ref.id) refById.set(ref.id, ref);
    const urlKey = normalizeUrlKey(ref.url);
    if (urlKey && !refByUrl.has(urlKey)) {
      refByUrl.set(urlKey, ref);
    }
  }

  const resolved: SearchReference[] = [];
  const seenIds = new Set<string>();

  for (const id of support.sourceIds ?? []) {
    const match = refById.get(id);
    if (match && !seenIds.has(match.id)) {
      seenIds.add(match.id);
      resolved.push(match);
    }
  }

  if (resolved.length === 0 && Array.isArray(support.sourceUrls)) {
    for (const rawUrl of support.sourceUrls) {
      const urlKey = normalizeUrlKey(rawUrl);
      if (!urlKey) continue;
      const match = refByUrl.get(urlKey);
      if (match && !seenIds.has(match.id)) {
        seenIds.add(match.id);
        resolved.push(match);
      }
    }
  }

  return resolved;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findClaimSpansInBlock(blockText: string, claimText: string): Array<{ start: number; end: number }> {
  const words = claimText.trim().split(/\s+/u).filter(Boolean);
  if (!blockText || words.length === 0) return [];

  // Count both exact and whitespace-equivalent occurrences, including overlaps.
  const pattern = words.map(escapeRegExp).join('\\s+');
  const matches = blockText.matchAll(new RegExp('(?=(' + pattern + '))', 'gu'));
  const spans: Array<{ start: number; end: number }> = [];
  for (const match of matches) {
    const start = match.index;
    const end = start + match[1].length;
    const wordChar = /[\p{L}\p{N}\p{M}_]/u;
    const characters = Array.from(match[1]);
    const before = Array.from(blockText.slice(Math.max(0, start - 2), start)).at(-1) ?? '';
    const after = Array.from(blockText.slice(end, end + 2))[0] ?? '';
    if (
      (wordChar.test(before) && wordChar.test(characters[0])) ||
      (wordChar.test(after) && wordChar.test(characters.at(-1) ?? ''))
    ) {
      continue;
    }
    spans.push({ start, end });
    if (spans.length === 2) break;
  }

  return spans;
}

/** Map only supports that identify exactly one visible location in the complete answer. */
export function collectUnambiguousClaimSupports<Block>(
  blocks: Array<{ block: Block; text: string }>,
  supports: CitationSupport[]
): Map<Block, CitationSupport[]> {
  const result = new Map<Block, CitationSupport[]>();
  for (const support of supports) {
    let target: { block: Block; text: string } | undefined;
    let ambiguous = false;
    for (const entry of blocks) {
      const spans = findClaimSpansInBlock(entry.text, support.text);
      if (spans.length === 0) continue;
      if (target || spans.length > 1) {
        ambiguous = true;
        break;
      }
      target = entry;
    }
    if (!target || ambiguous) continue;
    const allowed = result.get(target.block) ?? [];
    allowed.push(support);
    result.set(target.block, allowed);
  }
  return result;
}

/**
 * Resolves verified inline citation insertion offsets within a rendered block's plain text
 * using explicit claim-to-source supports (`groundingSupports` + `groundingChunks`).
 * Never auto-converts literal `[1]` numbers without explicit claim mappings.
 */
export function resolveClaimCitationInsertions(
  blockText: string,
  citationSupports: CitationSupport[] | undefined,
  references: SearchReference[] | undefined
): ClaimCitationInsertion[] {
  if (!blockText || !citationSupports || citationSupports.length === 0 || !references || references.length === 0) {
    return [];
  }

  const byOffset = new Map<number, SearchReference[]>();

  for (const support of citationSupports) {
    const spans = findClaimSpansInBlock(blockText, support.text);
    if (spans.length !== 1) continue;
    const [span] = spans;

    const resolvedRefs = resolveReferencesForSupport(support, references);
    if (resolvedRefs.length === 0) continue;

    const existing = byOffset.get(span.end) ?? [];
    const seen = new Set(existing.map((r) => r.id));
    for (const ref of resolvedRefs) {
      if (!seen.has(ref.id)) {
        seen.add(ref.id);
        existing.push(ref);
      }
    }
    byOffset.set(span.end, existing);
  }

  return Array.from(byOffset.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([offset, refs]) => ({ offset, references: refs }));
}

