import type {
  Attachment,
  ChatMessage,
  ChatModelId,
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
  onThoughtDelta?: (chunk: string) => void;
  onThinkingDuration?: (durationMs: number) => void;
  onSearchQueries?: (queries: string[]) => void;
  onReferences?: (references: SearchReference[]) => void;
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
  onThoughtDelta,
  onThinkingDuration,
  onSearchQueries,
  onReferences,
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
    let errorMsg = `Request failed (${response.status}).`;
    try {
      const payload = await response.json();
      if (payload?.error) errorMsg = payload.error;
    } catch {
      // Ignore parse error on non-JSON failure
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
      thoughtDelta?: string;
      thinkingDurationMs?: number;
      searchQueries?: string[];
      references?: SearchReference[];
      done?: boolean;
      error?: string;
    };
    if (parsed.error) {
      throw new Error(parsed.error);
    }
    if (parsed.done === true) completed = true;
    if (parsed.thoughtDelta) {
      onThoughtDelta?.(parsed.thoughtDelta);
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
    if (parsed.delta) {
      fullText += parsed.delta;
      onDelta(parsed.delta);
    }
  };

  while (true) {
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
  if (buffer.trim()) {
    for (const rawEvent of buffer.split(/\r?\n\r?\n/)) {
      try {
        processRawEvent(rawEvent);
      } catch (err) {
        if (!(err instanceof SyntaxError)) {
          throw err;
        }
      }
    }
  }

  if (!completed) {
    throw new Error('Response was interrupted before completion. Please try again.');
  }

  return fullText;
}

export async function generateDocumentTool(params: {
  model?: ChatModelId;
  prompt: string;
  existingContent?: string;
  refinementInstruction?: string;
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
      attachments: serializeAttachments(params.attachments),
    }),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || `Document generation failed (${response.status}).`);
  }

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
      attachments: serializeAttachments(params.attachments),
    }),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || `Slide generation failed (${response.status}).`);
  }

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
    }),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || `Image generation failed (${response.status}).`);
  }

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
      attachments: serializeAttachments(params.attachments),
    }),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || `HTML generation failed (${response.status}).`);
  }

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
