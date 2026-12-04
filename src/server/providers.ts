import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { sanitizeConversationTitle } from '../utils/chatLogic';
import type {
  CreateAppOptions,
  IncomingMessage,
  IncomingSkill,
  OpenAiContentPart,
  OpenAiMessage,
  SelectedModelId,
} from './types';

export const DEFAULT_LLM_BASE_URL = 'https://dashboard.ccs.halotec.my.id/v1';
export const LOCKED_MODEL = 'luna';
export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const SSE_IDLE_TIMEOUT_SECONDS = 120;
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 110_000;

export function getUpstreamTimeoutMs(options?: CreateAppOptions): number {
  const fromOpt = options?.upstreamTimeoutMs;
  if (typeof fromOpt === 'number' && Number.isFinite(fromOpt) && fromOpt > 0) {
    return Math.floor(fromOpt);
  }
  const fromEnv = Number(process.env.UPSTREAM_TIMEOUT_MS);
  if (Number.isFinite(fromEnv) && fromEnv > 0) {
    return Math.floor(fromEnv);
  }
  return DEFAULT_UPSTREAM_TIMEOUT_MS;
}

export function createUpstreamWatchdog(timeoutMs: number) {
  const controller = new AbortController();
  let timedOut = false;
  let clientAborted = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (controller.signal.aborted) return;
      timedOut = true;
      const err = new Error(
        `Model provider did not send data within ${Math.round(timeoutMs / 1000)}s.`
      ) as Error & { statusCode?: number };
      err.statusCode = 504;
      controller.abort(err);
    }, timeoutMs);
  };

  arm();

  return {
    signal: controller.signal,
    touch: () => {
      if (!controller.signal.aborted) {
        arm();
      }
    },
    abortFromClient: () => {
      clientAborted = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (!controller.signal.aborted) {
        controller.abort();
      }
    },
    dispose: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    isTimedOut: () => timedOut,
    isClientAborted: () => clientAborted,
  };
}

export const PDF_NOT_SUPPORTED =
  'PDF attachments cannot be read by the configured chat provider. Remove the PDF and attach its text as TXT or Markdown, or start a new chat without it.';

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

let cachedModelInfo: {
  baseUrl: string;
  resolvedModel: string;
  lunaCandidates: string[];
  availableModels: string[];
  fetchedAt: number;
} | null = null;

export function clearCachedModelInfo() {
  cachedModelInfo = null;
}

export function normalizeSelectedModel(raw: unknown): SelectedModelId {
  return raw === 'gemini' ? 'gemini' : 'luna';
}

export function getGeminiApiKey(options?: CreateAppOptions): string {
  const apiKey = (options?.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to use Gemini.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return apiKey;
}

export function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function normalizeGeminiFinishReason(reason: unknown): string | undefined {
  if (typeof reason !== 'string' || !reason) return undefined;
  const upper = reason.toUpperCase();
  if (upper === 'STOP') return 'stop';
  if (upper === 'MAX_TOKENS') return 'length';
  return upper.toLowerCase();
}

export function resolveGeminiThinkingLevel(reasoningMode: unknown): ThinkingLevel {
  if (reasoningMode === 'instant') return ThinkingLevel.LOW;
  if (reasoningMode === 'deep') return ThinkingLevel.HIGH;
  return ThinkingLevel.MEDIUM;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower === '169.254.169.254' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\./.test(lower) || /^192\.168\./.test(lower) || /^169\.254\./.test(lower)) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(lower);
  if (match172) {
    const octet = Number(match172[1]);
    if (octet >= 16 && octet <= 31) return true;
  }
  return false;
}

export function getLlmBaseUrl(options?: CreateAppOptions): string {
  if (options?.upstreamBaseUrl?.trim()) {
    return options.upstreamBaseUrl.trim().replace(/\/+$/, '');
  }
  const raw = (process.env.LLM_BASE_URL || DEFAULT_LLM_BASE_URL).trim();
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_LLM_BASE_URL;
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return DEFAULT_LLM_BASE_URL;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return DEFAULT_LLM_BASE_URL;
  }
}

export function getLlmApiKey(options?: CreateAppOptions): string {
  const apiKey = (
    options?.apiKey?.trim() ||
    process.env.LLM_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    const err = new Error(
      'LLM_API_KEY is not configured. Add your API key as LLM_API_KEY in Settings > Secrets to enable live responses from luna.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return apiKey;
}

function rankLunaModels(ids: string[]): string[] {
  const lunaOnly = Array.from(
    new Set(ids.filter((id) => id.toLowerCase().includes(LOCKED_MODEL)))
  );
  if (lunaOnly.length === 0) return [LOCKED_MODEL];

  const scoreModel = (id: string): number => {
    const lower = id.toLowerCase();
    if (lower === LOCKED_MODEL) return 0;
    const hasSlash = lower.includes('/');
    let prefixRank = 30;
    if (!hasSlash) prefixRank = 10;
    else if (lower.startsWith('hs/')) prefixRank = 20;
    else if (lower.startsWith('codex/')) prefixRank = 40;

    const versionBonus = lower.includes('6') ? 0 : lower.includes('5.6') ? 2 : 4;
    const variantBonus = lower.includes('pro') ? 1 : 0;
    return prefixRank + versionBonus + variantBonus;
  };

  return lunaOnly.sort((a, b) => scoreModel(a) - scoreModel(b) || a.localeCompare(b));
}

export async function fetchUpstreamModels(
  baseUrl: string,
  apiKey: string
): Promise<{ resolvedModel: string; lunaCandidates: string[]; availableModels: string[] }> {
  if (
    cachedModelInfo &&
    cachedModelInfo.baseUrl === baseUrl &&
    Date.now() - cachedModelInfo.fetchedAt < 60_000
  ) {
    return {
      resolvedModel: cachedModelInfo.resolvedModel,
      lunaCandidates: cachedModelInfo.lunaCandidates,
      availableModels: cachedModelInfo.availableModels,
    };
  }

  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      return {
        resolvedModel: LOCKED_MODEL,
        lunaCandidates: [LOCKED_MODEL],
        availableModels: [],
      };
    }
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const ids = Array.isArray(json.data)
      ? json.data
          .map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
          .filter(Boolean)
      : [];

    const lunaCandidates = rankLunaModels(ids);
    const resolvedModel = lunaCandidates[0] || LOCKED_MODEL;
    cachedModelInfo = {
      baseUrl,
      resolvedModel,
      lunaCandidates,
      availableModels: ids,
      fetchedAt: Date.now(),
    };
    return { resolvedModel, lunaCandidates, availableModels: ids };
  } catch {
    return {
      resolvedModel: LOCKED_MODEL,
      lunaCandidates: [LOCKED_MODEL],
      availableModels: [],
    };
  }
}

function promoteWorkingLunaModel(modelId: string) {
  if (!cachedModelInfo) return;
  const rest = cachedModelInfo.lunaCandidates.filter((m) => m !== modelId);
  cachedModelInfo.resolvedModel = modelId;
  cachedModelInfo.lunaCandidates = [modelId, ...rest];
}

export async function fetchLunaCompletionWithFailover(params: {
  baseUrl: string;
  apiKey: string;
  messages: OpenAiMessage[];
  stream: boolean;
  signal?: AbortSignal;
}): Promise<Response> {
  const { lunaCandidates } = await fetchUpstreamModels(params.baseUrl, params.apiKey);
  let lastFailedResponse: Response | null = null;

  for (let i = 0; i < lunaCandidates.length; i += 1) {
    const modelId = lunaCandidates[i];
    const response = await fetch(`${params.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        messages: params.messages,
        stream: params.stream,
      }),
      signal: params.signal,
    });

    if (response.ok) {
      promoteWorkingLunaModel(modelId);
      return response;
    }

    lastFailedResponse = response;
    const retryable =
      response.status === 429 ||
      response.status === 404 ||
      response.status === 400 ||
      response.status >= 500;
    if (!retryable || i === lunaCandidates.length - 1) {
      return response;
    }
    try {
      await response.text();
    } catch {
      // Ignore drain error
    }
  }

  return lastFailedResponse as Response;
}

export function sanitizeGeneratedHtml(rawHtml: string): string {
  const trimmed = rawHtml.trim();
  const stripped = trimmed
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '');

  if (!stripped) {
    return '<!doctype html><html lang="en"><body><p>Empty HTML document.</p></body></html>';
  }
  if (!/<html[\s>]/i.test(stripped)) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head><body>${stripped}</body></html>`;
  }
  return stripped;
}

function unwrapNestedErrorMessage(raw: string): string {
  let current = raw.trim();
  for (let depth = 0; depth < 4; depth += 1) {
    if (!current.startsWith('{')) break;
    try {
      const parsed = JSON.parse(current) as {
        message?: unknown;
        error?: { message?: unknown } | string;
      };
      const next =
        typeof parsed.error === 'string'
          ? parsed.error
          : typeof parsed.error?.message === 'string'
            ? parsed.error.message
            : typeof parsed.message === 'string'
              ? parsed.message
              : null;
      if (!next || next === current) break;
      current = next.trim();
    } catch {
      break;
    }
  }
  return current || 'Unexpected server error.';
}

export function formatApiError(err: unknown): { status: number; message: string } {
  const status =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: number }).statusCode) || 500
      : typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status) || 500
        : 500;

  const rawMsg = unwrapNestedErrorMessage(
    err instanceof Error ? err.message : 'Unexpected server error.'
  );

  if (status === 401 || status === 403) {
    return {
      status,
      message:
        'API key was rejected by the model provider. Verify your LLM_API_KEY or GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message: 'Rate limit reached. Please wait a moment and try again.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMsg,
  };
}

export function usesPdfAttachment(msg: IncomingMessage): boolean {
  return (
    Array.isArray(msg?.attachments) &&
    msg.attachments.some(
      (attachment) =>
        (typeof attachment?.mimeType === 'string' &&
          attachment.mimeType.trim().toLowerCase() === 'application/pdf') ||
        (typeof attachment?.name === 'string' && /\.pdf$/i.test(attachment.name.trim()))
    )
  );
}

export function buildOpenAiContent(msg: IncomingMessage): string | OpenAiContentPart[] {
  if (usesPdfAttachment(msg)) {
    throw Object.assign(new Error(PDF_NOT_SUPPORTED), { statusCode: 415 });
  }
  const parts: OpenAiContentPart[] = [];
  let hasImage = false;

  if (Array.isArray(msg.attachments)) {
    for (const att of msg.attachments.slice(0, 4)) {
      const mime = typeof att.mimeType === 'string' ? att.mimeType : '';
      if (!ALLOWED_MIME_TYPES.has(mime)) continue;

      if (att.textContent && typeof att.textContent === 'string') {
        const safeText = att.textContent.slice(0, 40000);
        parts.push({
          type: 'text',
          text: `[Attached file: ${String(att.name || 'document').slice(0, 120)}]\n${safeText}`,
        });
      } else if (att.base64Data && typeof att.base64Data === 'string') {
        if (mime.startsWith('image/') && att.base64Data.length <= 14_000_000) {
          hasImage = true;
          parts.push({
            type: 'image_url',
            image_url: {
              url: `data:${mime};base64,${att.base64Data}`,
            },
          });
        }
      }
    }
  }

  const trimmedText = typeof msg.content === 'string' ? msg.content.trim().slice(0, 32000) : '';
  if (trimmedText) {
    parts.push({ type: 'text', text: trimmedText });
  } else if (parts.length > 0) {
    parts.push({
      type: 'text',
      text: 'Please analyze the attached file(s) and summarize the key information.',
    });
  }

  if (parts.length === 0) return '';
  if (!hasImage) {
    return parts
      .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
      .map((p) => p.text)
      .join('\n\n');
  }
  return parts;
}

export function buildSystemInstruction(
  responseTone?: string,
  customInstructions?: string,
  activeSkills?: IncomingSkill[]
): string {
  const toneGuide =
    responseTone === 'concise'
      ? 'Keep answers crisp, direct, and scannable with short paragraphs and concise bullet points.'
      : responseTone === 'detailed'
        ? 'Provide thorough, well-structured answers with examples, reasoning, and clear headings when helpful.'
        : 'Be clear, practical, and naturally conversational. Use clean Markdown headings, tables, or lists only when they genuinely improve clarity.';

  const custom =
    typeof customInstructions === 'string' && customInstructions.trim().length > 0
      ? `\n\nUser preferences:\n${customInstructions.trim().slice(0, 1200)}`
      : '';

  const validSkills = Array.isArray(activeSkills)
    ? activeSkills
        .slice(0, 6)
        .filter(
          (s) =>
            s &&
            typeof s.name === 'string' &&
            typeof s.instructions === 'string' &&
            s.instructions.trim().length > 0
        )
    : [];

  const skillsBlock =
    validSkills.length > 0
      ? `\n\nActive Skills (follow these instructions carefully):\n${validSkills
          .map(
            (s) =>
              `### Skill: ${String(s.name).trim().slice(0, 64)}\n${String(s.instructions).trim().slice(0, 2400)}`
          )
          .join('\n\n')}`
      : '';

  const richUiGuide = `
When visual structure genuinely improves clarity (such as benchmarks, architecture flows, UI layouts, trade-off decisions, or KPI summaries), you may embed compact valid JSON inside one of these fenced code blocks:
- \`\`\`chart-bar\`\`\` — Horizontal bar benchmark: {"title":"...","subtitle":"...","unit":"ms","items":[{"label":"...","value":136,"highlight":true,"note":"..."}],"sourceLabel":"...","footnote":"..."}
- \`\`\`chart-multi\`\`\` — Multi-metric comparison: {"title":"...","subtitle":"...","maxValue":5,"series":[{"key":"speed","label":"Speed","color":"teal"},{"key":"rigor","label":"Rigor","color":"indigo"}],"rows":[{"label":"Option A","values":{"speed":5,"rigor":3}}]}
- \`\`\`decision-matrix\`\`\` — Interactive weighted trade-off matrix: {"title":"Interactive decision matrix","subtitle":"...","maxScore":10,"options":["Option A","Option B"],"criteria":[{"id":"c1","label":"Performance","weight":30,"scores":{"Option A":9,"Option B":7}}]}
- \`\`\`diagram\`\`\` — Clickable multi-phase architecture/flow diagram: {"title":"...","phases":[{"title":"Phase 1 — ...","layout":"row"|"stack"|"branch","nodes":[{"id":"n1","label":"...","sublabel":"...","variant":"default"|"highlight"|"dashed","detail":"..."}],"footerNode":{"id":"f1","label":"...","variant":"dashed","detail":"..."},"caption":"..."}]}
- \`\`\`wireframe\`\`\` — Clickable UI wireframe: {"title":"...","device":"desktop"|"mobile","regions":[{"id":"r1","label":"Header","role":"header"|"sidebar"|"metric"|"chart"|"list"|"cta"|"panel","value":"...","span":"full"|"half"|"third","detail":"..."}]}
- \`\`\`stats\`\`\` — KPI metric strip: {"title":"...","items":[{"label":"...","value":"21 dB","delta":"-38% noise","trend":"up"|"down"|"neutral"}]}
Only use valid JSON inside these blocks (no comments or trailing commas) and pair them with concise prose.`;

  return `You are Luma, a calm, capable everyday AI assistant powered by Luna. Help the user with general questions, photo and document analysis, writing, brainstorming, and practical problem-solving.\n\nStyle guideline: ${toneGuide}\n${richUiGuide}${skillsBlock}${custom}`;
}

export function extractJsonObject(rawText: string): Record<string, unknown> {
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === 'object') return direct as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const sliced = JSON.parse(cleaned.slice(start, end + 1));
      if (sliced && typeof sliced === 'object') return sliced as Record<string, unknown>;
    }
  }
  throw new Error('The model returned an unexpected non-JSON format. Please try again.');
}

/**
 * Extracts a structured HTML Studio payload whether the model replied with valid JSON
 * OR raw/fenced `<!doctype html>` markup. Prevents "Unexpected token '<', '<!doctype '..." errors.
 */
export function extractHtmlToolPayload(
  rawText: string,
  fallbackPrompt = ''
): { title: string; subtitle: string; summary: string; html: string } {
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  try {
    const parsed = extractJsonObject(withoutThink);
    if (typeof parsed.html === 'string' && parsed.html.trim().length > 0) {
      return {
        title: String(parsed.title || 'HTML Prototype').slice(0, 140),
        subtitle: String(parsed.subtitle || 'Interactive single-file HTML').slice(0, 200),
        summary: String(parsed.summary || 'Your HTML page is ready in HTML Studio.'),
        html: sanitizeGeneratedHtml(parsed.html),
      };
    }
  } catch {
    // Fall through to raw HTML extraction
  }

  let htmlCandidate = '';
  const htmlFence = /```(?:html|htm)?\s*([\s\S]*?)```/i.exec(withoutThink);
  if (htmlFence && /<!doctype|<html|<body|<div|<main|<section|<style/i.test(htmlFence[1])) {
    htmlCandidate = htmlFence[1].trim();
  } else {
    const docStart = withoutThink.search(/<!doctype\s+html|<html[\s>]/i);
    if (docStart !== -1) {
      const docEnd = withoutThink.search(/<\/html>/i);
      htmlCandidate =
        docEnd !== -1
          ? withoutThink.slice(docStart, docEnd + '</html>'.length).trim()
          : withoutThink.slice(docStart).trim();
    }
  }

  if (htmlCandidate) {
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(htmlCandidate);
    const derivedTitle = sanitizeConversationTitle(
      titleMatch?.[1] || fallbackPrompt || 'Interactive Prototype',
      'Interactive Prototype'
    );
    return {
      title: derivedTitle.slice(0, 140),
      subtitle: 'Interactive single-file HTML prototype',
      summary: `Built "${derivedTitle}" in HTML Studio.`,
      html: sanitizeGeneratedHtml(htmlCandidate),
    };
  }

  throw new Error('The model did not return valid HTML or JSON output. Please try again.');
}

export function openAiContentToGeminiParts(
  content: string | OpenAiContentPart[]
): Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> {
  if (typeof content === 'string') {
    return content ? [{ text: content }] : [];
  }
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  for (const part of content) {
    if (part.type === 'text' && part.text) {
      parts.push({ text: part.text });
    } else if (part.type === 'image_url' && part.image_url?.url) {
      const match = /^data:([^;]+);base64,(.+)$/i.exec(part.image_url.url);
      if (match) {
        parts.push({
          inlineData: {
            mimeType: match[1],
            data: match[2],
          },
        });
      }
    }
  }
  return parts;
}

async function parseLunaCompletionText(response: Response): Promise<string> {
  const rawBody = await response.text();
  const trimmed = rawBody.trim();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (!response.ok) {
    let detail = `Upstream error (${response.status})`;
    if (trimmed.startsWith('{')) {
      try {
        const errJson = JSON.parse(trimmed) as { error?: { message?: string } | string };
        if (typeof errJson.error === 'string') {
          detail = errJson.error;
        } else if (errJson.error?.message) {
          detail = errJson.error.message;
        }
      } catch {
        // Keep status fallback
      }
    } else if (contentType.includes('text/html') || /^<!doctype|^<html/i.test(trimmed)) {
      detail = `The model gateway returned an HTML error page (HTTP ${response.status}). Please try again in a moment.`;
    }
    const err = new Error(detail) as Error & { statusCode?: number };
    err.statusCode = response.status;
    throw err;
  }

  if (contentType.includes('text/html') || /^<!doctype|^<html/i.test(trimmed)) {
    const err = new Error(
      'The model gateway returned an unexpected HTML page instead of a completion response. Please try again.'
    ) as Error & { statusCode?: number };
    err.statusCode = 502;
    throw err;
  }

  try {
    const data = JSON.parse(trimmed) as {
      error?: { message?: string } | string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    if (data?.error) {
      const msg =
        typeof data.error === 'string'
          ? data.error
          : data.error.message || 'Upstream completion error.';
      const err = new Error(msg) as Error & { statusCode?: number };
      err.statusCode = 502;
      throw err;
    }
    return data.choices?.[0]?.message?.content ?? '';
  } catch (err) {
    if (err instanceof Error && 'statusCode' in err) throw err;
    const wrapped = new Error(
      'Received a non-JSON response from the model provider. Please try again.'
    ) as Error & { statusCode?: number };
    wrapped.statusCode = 502;
    throw wrapped;
  }
}

export async function callModelRawCompletion(
  selectedModel: SelectedModelId,
  systemPrompt: string,
  userContent: string | OpenAiContentPart[],
  options?: CreateAppOptions,
  extra?: { expectJson?: boolean; lowLatency?: boolean }
): Promise<string> {
  if (selectedModel === 'gemini') {
    const apiKey = getGeminiApiKey(options);
    const parts = openAiContentToGeminiParts(userContent);
    const resolvedSystemInstruction = extra?.expectJson
      ? `${systemPrompt}\n\nRespond with a single valid JSON object only.`
      : systemPrompt;

    if (options?.geminiCompletionOverride) {
      return options.geminiCompletionOverride({
        model: GEMINI_MODEL,
        systemInstruction: resolvedSystemInstruction,
        parts,
      });
    }

    const ai = createGeminiClient(apiKey);
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: resolvedSystemInstruction,
        ...(extra?.expectJson ? { responseMimeType: 'application/json' } : {}),
        ...(extra?.lowLatency
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
      },
    });
    return response.text ?? '';
  }

  const apiKey = getLlmApiKey(options);
  const baseUrl = getLlmBaseUrl(options);
  const messages: OpenAiMessage[] = [
    {
      role: 'system',
      content: extra?.expectJson
        ? `${systemPrompt}\n\nRespond with a single valid JSON object only. Do not include markdown fences or commentary outside the JSON object.`
        : systemPrompt,
    },
    { role: 'user', content: userContent },
  ];

  const response = await fetchLunaCompletionWithFailover({
    baseUrl,
    apiKey,
    messages,
    stream: false,
  });

  return parseLunaCompletionText(response);
}

export async function callModelJsonCompletion(
  selectedModel: SelectedModelId,
  systemPrompt: string,
  userContent: string | OpenAiContentPart[],
  options?: CreateAppOptions
): Promise<Record<string, unknown>> {
  const text = await callModelRawCompletion(selectedModel, systemPrompt, userContent, options, {
    expectJson: true,
  });
  return extractJsonObject(text);
}
