import type {
  ActivityStep,
  Attachment,
  ChatMessage,
  ChatModelId,
  CitationSupport,
  DocumentArtifact,
  HtmlArtifact,
  ReasoningMode,
  ResponseTone,
  SearchReference,
  SlideDeckArtifact,
  SlideItem,
  SlideThemeId,
  VisualArtifact,
} from '../types/chat';

export class StreamInterruptedError extends Error {
  readonly streamStatus = 'interrupted' as const;
  constructor(message = 'Response was interrupted before completion. Please try again.') {
    super(message);
    this.name = 'StreamInterruptedError';
  }
}

interface StreamChatParams {
  messages: ChatMessage[];
  model?: ChatModelId;
  reasoningMode: ReasoningMode;
  responseTone: ResponseTone;
  customInstructions: string;
  activeSkills?: Array<{ name: string; slug: string; instructions: string }>;
  useWebSearch?: boolean;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
  onThinkingDuration?: (durationMs: number) => void;
  onSearchQueries?: (queries: string[]) => void;
  onReferences?: (references: SearchReference[]) => void;
  onCitationSupports?: (supports: CitationSupport[]) => void;
  onActivity?: (step: ActivityStep) => void;
}

function serializeAttachments(attachments?: Attachment[]) {
  if (!attachments || attachments.length === 0) return [];
  return attachments.map((att) => ({
    name: att.name,
    mimeType: att.mimeType,
    base64Data: att.base64Data,
    textContent: att.textContent,
  }));
}

async function readJsonResponse<T extends Record<string, unknown>>(
  response: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await response.text();
  const trimmed = rawText.trim();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const looksLikeHtml = contentType.includes('text/html') || /^<!doctype|^<html/i.test(trimmed);

  let payload: (T & { error?: string }) | null = null;
  if (trimmed && !looksLikeHtml) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        payload = parsed as T & { error?: string };
      }
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (payload?.error) {
      throw new Error(payload.error);
    }
    if (looksLikeHtml) {
      throw new Error(
        `The server returned an HTML error page (HTTP ${response.status}). The request may have timed out — please try again.`
      );
    }
    throw new Error(`${fallbackError} (${response.status}).`);
  }

  if (!payload) {
    if (looksLikeHtml) {
      throw new Error(
        'The server returned an HTML page instead of structured JSON. Please retry your request.'
      );
    }
    throw new Error('The server returned an unreadable response. Please try again.');
  }

  return payload;
}

export async function streamChatCompletion({
  messages,
  model = 'luna',
  reasoningMode,
  responseTone,
  customInstructions,
  activeSkills = [],
  useWebSearch = true,
  signal,
  onDelta,
  onThinkingDuration,
  onSearchQueries,
  onReferences,
  onCitationSupports,
  onActivity,
}: StreamChatParams): Promise<string> {
  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
        attachments: serializeAttachments(m.attachments),
      })),
      model,
      reasoningMode,
      responseTone,
      customInstructions,
      activeSkills,
      useWebSearch,
    }),
  });

  if (!response.ok) {
    const raw = await response.text();
    let errorMsg = `Request failed (${response.status}).`;
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      try {
        const payload = JSON.parse(trimmed) as { error?: string };
        if (payload?.error) errorMsg = payload.error;
      } catch {
        // Keep status message
      }
    } else if (/^<!doctype|^<html/i.test(trimmed)) {
      errorMsg = `The server returned an HTML error page (HTTP ${response.status}). Please try again.`;
    }
    throw new Error(errorMsg);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Streaming response body unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let completed = false;

  const processRawEvent = (rawEvent: string) => {
    const line = rawEvent
      .split(/\r?\n/)
      .find((l) => l.startsWith('data:'));
    if (!line) return;

    const jsonText = line.slice(5).trim();
    if (!jsonText) return;

    const parsed = JSON.parse(jsonText) as {
      delta?: string;
      thinkingDurationMs?: number;
      searchQueries?: string[];
      references?: SearchReference[];
      citationSupports?: CitationSupport[];
      activity?: ActivityStep;
      done?: boolean;
      error?: string;
    };
    if (parsed.error) {
      throw new Error(parsed.error);
    }
    if (parsed.done === true) completed = true;
    if (parsed.activity) {
      onActivity?.(parsed.activity);
    }
    if (typeof parsed.thinkingDurationMs === 'number') {
      onThinkingDuration?.(parsed.thinkingDurationMs);
    }
    if (Array.isArray(parsed.searchQueries)) {
      onSearchQueries?.(parsed.searchQueries);
    }
    if (Array.isArray(parsed.references)) {
      onReferences?.(parsed.references);
    }
    if (Array.isArray(parsed.citationSupports)) {
      onCitationSupports?.(parsed.citationSupports);
    }
    if (parsed.delta) {
      fullText += parsed.delta;
      onDelta(parsed.delta);
    }
  };

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? '';

      for (const rawEvent of events) {
        processRawEvent(rawEvent);
      }
    }

    buffer += decoder.decode();
    // Only process events that ended cleanly with an SSE frame boundary (\r?\n\r?\n).
    // Any remaining unframed tail (e.g. truncated `data: {"done":true}` without `\n\n`) must be rejected.
    if (buffer.includes('\n\n') || buffer.includes('\r\n\r\n')) {
      const completeEvents = buffer.split(/\r?\n\r?\n/);
      completeEvents.pop();
      for (const rawEvent of completeEvents) {
        processRawEvent(rawEvent);
      }
    }
  } catch (err) {
    if ((err instanceof DOMException && err.name === 'AbortError') || signal?.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException('Aborted', 'AbortError');
    }
    throw err;
  }

  if (!completed) {
    throw new StreamInterruptedError('Response was interrupted before completion. Please try again.');
  }

  return fullText;
}

export async function generateConversationTitle(params: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  model?: ChatModelId;
  signal?: AbortSignal;
}): Promise<string | null> {
  try {
    const response = await fetch('/api/chat/title', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        model: params.model ?? 'luna',
        messages: params.messages,
      }),
    });
    const payload = await readJsonResponse<{ title?: string }>(response, 'Title generation failed');
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    return title || null;
  } catch {
    return null;
  }
}

export async function generateDocumentTool(params: {
  model?: ChatModelId;
  prompt: string;
  existingContent?: string;
  refinementInstruction?: string;
  conversationContext?: string;
  attachments?: Attachment[];
  signal?: AbortSignal;
}): Promise<{ summary: string; artifact: DocumentArtifact }> {
  const response = await fetch('/api/tools/document', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      model: params.model ?? 'luna',
      prompt: params.prompt,
      existingContent: params.existingContent,
      refinementInstruction: params.refinementInstruction,
      conversationContext: params.conversationContext,
      attachments: serializeAttachments(params.attachments),
    }),
  });

  const payload = await readJsonResponse<{
    summary: string;
    title: string;
    subtitle: string;
    category: string;
    content: string;
  }>(response, 'Document generation failed');

  return {
    summary: payload.summary,
    artifact: {
      id: `doc-${Date.now()}`,
      type: 'document',
      title: payload.title,
      subtitle: payload.subtitle,
      category: payload.category,
      content: payload.content,
      updatedAt: Date.now(),
    },
  };
}

export async function generateSlidesTool(params: {
  model?: ChatModelId;
  prompt: string;
  slideCount?: number;
  theme?: SlideThemeId;
  existingSlides?: SlideItem[];
  refinementInstruction?: string;
  conversationContext?: string;
  attachments?: Attachment[];
  signal?: AbortSignal;
}): Promise<{ summary: string; artifact: SlideDeckArtifact }> {
  const response = await fetch('/api/tools/slides', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      model: params.model ?? 'luna',
      prompt: params.prompt,
      slideCount: params.slideCount,
      theme: params.theme,
      existingSlides: params.existingSlides,
      refinementInstruction: params.refinementInstruction,
      conversationContext: params.conversationContext,
      attachments: serializeAttachments(params.attachments),
    }),
  });

  const payload = await readJsonResponse<{
    summary: string;
    title: string;
    subtitle: string;
    theme: SlideThemeId;
    slides: SlideItem[];
  }>(response, 'Slide generation failed');

  return {
    summary: payload.summary,
    artifact: {
      id: `deck-${Date.now()}`,
      type: 'slides',
      title: payload.title,
      subtitle: payload.subtitle,
      theme: payload.theme,
      slides: payload.slides,
      updatedAt: Date.now(),
    },
  };
}

export async function generateVisualTool(params: {
  model?: ChatModelId;
  prompt: string;
  style?: string;
  aspectRatio?: '1:1' | '16:9' | '4:3';
  existingSvg?: string;
  refinementInstruction?: string;
  conversationContext?: string;
  signal?: AbortSignal;
}): Promise<{ summary: string; artifact: VisualArtifact }> {
  const response = await fetch('/api/tools/visual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      model: params.model ?? 'luna',
      prompt: params.prompt,
      style: params.style,
      aspectRatio: params.aspectRatio,
      existingSvg: params.existingSvg,
      refinementInstruction: params.refinementInstruction,
      conversationContext: params.conversationContext,
    }),
  });

  const payload = await readJsonResponse<{
    summary: string;
    title: string;
    style: string;
    aspectRatio: '1:1' | '16:9' | '4:3';
    palette: string[];
    svgMarkup: string;
  }>(response, 'Image generation failed');

  return {
    summary: payload.summary,
    artifact: {
      id: `vis-${Date.now()}`,
      type: 'visual',
      title: payload.title,
      prompt: params.prompt,
      style: payload.style,
      aspectRatio: payload.aspectRatio,
      palette: payload.palette,
      svgMarkup: payload.svgMarkup,
      updatedAt: Date.now(),
    },
  };
}

export async function generateHtmlTool(params: {
  model?: ChatModelId;
  prompt: string;
  existingHtml?: string;
  refinementInstruction?: string;
  conversationContext?: string;
  attachments?: Attachment[];
  signal?: AbortSignal;
}): Promise<{ summary: string; artifact: HtmlArtifact }> {
  const response = await fetch('/api/tools/html', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      model: params.model ?? 'luna',
      prompt: params.prompt,
      existingHtml: params.existingHtml,
      refinementInstruction: params.refinementInstruction,
      conversationContext: params.conversationContext,
      attachments: serializeAttachments(params.attachments),
    }),
  });

  const payload = await readJsonResponse<{
    summary: string;
    title: string;
    subtitle: string;
    html: string;
  }>(response, 'HTML generation failed');

  return {
    summary: payload.summary,
    artifact: {
      id: `html-${Date.now()}`,
      type: 'html',
      title: payload.title,
      subtitle: payload.subtitle,
      html: payload.html,
      updatedAt: Date.now(),
    },
  };
}

