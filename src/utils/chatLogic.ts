import type {
  Attachment,
  ChatThread,
  PromptTemplate,
  SlideDeckArtifact,
  SlideItem,
  ToolMode,
} from '../types/chat';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_DOC_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;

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

  const normalizedType = normalizeMimeType(file.type, file.name);
  if (ALLOWED_IMAGE_MIME_TYPES.has(normalizedType)) {
    return { valid: true, kind: 'image' };
  }

  if (ALLOWED_DOC_MIME_TYPES.has(normalizedType)) {
    return { valid: true, kind: 'document' };
  }

  return {
    valid: false,
    error: `Unsupported file type for "${file.name}". Use PNG, JPG, WebP, PDF, TXT, MD, CSV, or JSON.`,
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
      return 'New Visual';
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
    id: 'tpl-brief',
    command: '/doc',
    title: 'Draft a structured document',
    description: 'Create an editable project brief, memo, or proposal in Doc Studio',
    toolMode: 'doc',
    prompt: 'Write a clear, structured project brief for ',
  },
  {
    id: 'tpl-ppt',
    command: '/slides',
    title: 'Design a presentation deck',
    description: 'Generate a 6-slide presentation ready for live preview and .pptx export',
    toolMode: 'slides',
    prompt: 'Design a clean 6-slide presentation deck about ',
  },
  {
    id: 'tpl-visual',
    command: '/visual',
    title: 'Create an illustration or diagram',
    description: 'Design a crisp vector illustration, flowchart, or poster in Visual Studio',
    toolMode: 'visual',
    prompt: 'Create a minimalist editorial vector illustration of ',
  },
  {
    id: 'tpl-photo',
    command: '/analyze',
    title: 'Analyze photo or table',
    description: 'Extract text, numbers, or visual insights from an uploaded image',
    toolMode: 'chat',
    prompt: 'Analyze the attached image carefully. Extract all key text/details and highlight what stands out.',
  },
  {
    id: 'tpl-email',
    command: '/polish',
    title: 'Rewrite & polish writing',
    description: 'Improve clarity, tone, and structure without losing your voice',
    toolMode: 'chat',
    prompt: 'Polish the message below so it sounds natural, concise, and clear:\n\n',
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
