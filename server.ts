import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { sanitizeSvgMarkup } from './src/utils/svgSanitizer';
import { sanitizeConversationTitle } from './src/utils/chatLogic';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_LLM_BASE_URL = 'https://dashboard.ccs.halotec.my.id/v1';
const LOCKED_MODEL = 'luna';
const GEMINI_MODEL = 'gemini-4-hydrogen';

export type SelectedModelId = 'luna' | 'gemini';

export interface GeminiStreamChunkLike {
  text?: string;
  candidates?: Array<{
    finishReason?: string | null;
    content?: {
      parts?: Array<{
        text?: string;
        thought?: boolean;
      }>;
    };
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: Array<{
        web?: {
          uri?: string;
          title?: string;
        };
      }>;
    };
  }>;
}

export interface CreateAppOptions {
  /** Test-only override allowing a local loopback fake upstream without weakening env SSRF checks. */
  upstreamBaseUrl?: string;
  /** Test-only override so automated tests never require or mutate real API keys. */
  apiKey?: string;
  /** Test-only override for GEMINI_API_KEY. */
  geminiApiKey?: string;
  /** Test-only override for Gemini streaming so unit tests never call external APIs. */
  geminiStreamOverride?: (params: {
    model: string;
    systemInstruction: string;
    contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> }>;
    useWebSearch?: boolean;
    thinkingLevel?: ThinkingLevel;
  }) => AsyncIterable<GeminiStreamChunkLike> | Promise<AsyncIterable<GeminiStreamChunkLike>>;
}

function normalizeSelectedModel(raw: unknown): SelectedModelId {
  return raw === 'gemini' ? 'gemini' : 'luna';
}

function getGeminiApiKey(options?: CreateAppOptions): string {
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

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeGeminiFinishReason(reason: unknown): string | undefined {
  if (typeof reason !== 'string' || !reason) return undefined;
  const upper = reason.toUpperCase();
  if (upper === 'STOP') return 'stop';
  if (upper === 'MAX_TOKENS') return 'length';
  return upper.toLowerCase();
}

function resolveGeminiThinkingLevel(reasoningMode: unknown): ThinkingLevel {
  if (reasoningMode === 'instant') return ThinkingLevel.LOW;
  if (reasoningMode === 'deep') return ThinkingLevel.HIGH;
  return ThinkingLevel.MEDIUM;
}

function chatTerminalFrame(finishReason: unknown, sawDoneMarker = false) {
  return finishReason === 'stop' || (finishReason === undefined && sawDoneMarker)
    ? { done: true }
    : { error: 'Response was interrupted before completion. Please try again.' };
}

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

function getLlmBaseUrl(): string {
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

function getLlmApiKey(): string {
  const apiKey = (process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error(
      'LLM_API_KEY is not configured. Add your API key as LLM_API_KEY in Settings > Secrets to enable live responses from luna.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return apiKey;
}

let cachedModelInfo: {
  baseUrl: string;
  resolvedModel: string;
  lunaCandidates: string[];
  availableModels: string[];
  fetchedAt: number;
} | null = null;

function rankLunaModels(ids: string[]): string[] {
  const lunaOnly = Array.from(
    new Set(ids.filter((id) => id.toLowerCase().includes(LOCKED_MODEL)))
  );
  if (lunaOnly.length === 0) return [LOCKED_MODEL];

  const scoreModel = (id: string): number => {
    const lower = id.toLowerCase();
    if (lower === LOCKED_MODEL) return 0;
    const hasSlash = lower.includes('/');
    // Prefer unprefixed primary routes (gpt-6-luna, gpt-5.6-luna), then hs/, then codex/
    let prefixRank = 30;
    if (!hasSlash) prefixRank = 10;
    else if (lower.startsWith('hs/')) prefixRank = 20;
    else if (lower.startsWith('codex/')) prefixRank = 40;

    // Prefer newer versions (6 > 5.6) and standard over -pro
    const versionBonus = lower.includes('6') ? 0 : lower.includes('5.6') ? 2 : 4;
    const variantBonus = lower.includes('pro') ? 1 : 0;
    return prefixRank + versionBonus + variantBonus;
  };

  return lunaOnly.sort((a, b) => scoreModel(a) - scoreModel(b) || a.localeCompare(b));
}

async function fetchUpstreamModels(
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

async function fetchLunaCompletionWithFailover(params: {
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
    // Fail over across alternate Luna routes on rate-limit, unavailable model, or upstream 5xx
    const retryable =
      response.status === 429 ||
      response.status === 404 ||
      response.status === 400 ||
      response.status >= 500;
    if (!retryable || i === lunaCandidates.length - 1) {
      return response;
    }
    // Consume failed response body so sockets are released cleanly before trying next Luna route
    try {
      await response.text();
    } catch {
      // Ignore drain error
    }
  }

  return lastFailedResponse as Response;
}

function sanitizeGeneratedHtml(rawHtml: string): string {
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

function formatApiError(err: unknown): { status: number; message: string } {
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

interface IncomingAttachment {
  name?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: IncomingAttachment[];
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAiContentPart[];
}

function usesPdfAttachment(msg: IncomingMessage): boolean {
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

const PDF_NOT_SUPPORTED =
  'PDF attachments cannot be read by the configured chat provider. Remove the PDF and attach its text as TXT or Markdown, or start a new chat without it.';

function buildOpenAiContent(msg: IncomingMessage): string | OpenAiContentPart[] {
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

interface IncomingSkill {
  name?: string;
  slug?: string;
  instructions?: string;
}

function buildSystemInstruction(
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

function extractJsonObject(rawText: string): Record<string, unknown> {
  // Strip optional <think>...</think> blocks emitted by reasoning models
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // Strip optional fenced markdown block
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === 'object') return direct as Record<string, unknown>;
  } catch {
    // Fallback: slice between first { and last }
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

function openAiContentToGeminiParts(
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

async function callModelRawCompletion(
  selectedModel: SelectedModelId,
  systemPrompt: string,
  userContent: string | OpenAiContentPart[],
  options?: CreateAppOptions,
  extra?: { expectJson?: boolean; lowLatency?: boolean }
): Promise<string> {
  if (selectedModel === 'gemini') {
    const apiKey = getGeminiApiKey(options);
    const ai = createGeminiClient(apiKey);
    const parts = openAiContentToGeminiParts(userContent);

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: extra?.expectJson
          ? `${systemPrompt}\n\nRespond with a single valid JSON object only.`
          : systemPrompt,
        ...(extra?.expectJson ? { responseMimeType: 'application/json' } : {}),
        ...(extra?.lowLatency
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
      },
    });
    return response.text ?? '';
  }

  const apiKey = options?.apiKey?.trim() || getLlmApiKey();
  const baseUrl = options?.upstreamBaseUrl?.trim().replace(/\/+$/, '') || getLlmBaseUrl();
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

async function callModelJsonCompletion(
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

/**
 * Stateful parser to split inline `<think>...</think>` segments out of streamed content deltas,
 * in case the upstream `luna` endpoint emits reasoning inside tags instead of `reasoning_content`.
 */
class ThinkTagSplitter {
  private insideThink = false;
  private buffer = '';

  push(chunk: string): { thought: string; answer: string } {
    this.buffer += chunk;
    let thought = '';
    let answer = '';

    while (this.buffer.length > 0) {
      if (!this.insideThink) {
        const openIdx = this.buffer.indexOf('<think>');
        if (openIdx !== -1) {
          answer += this.buffer.slice(0, openIdx);
          this.buffer = this.buffer.slice(openIdx + 7);
          this.insideThink = true;
        } else {
          // Hold back up to 6 trailing chars in case `<think>` is split across chunks
          const safeLen = Math.max(0, this.buffer.length - 6);
          answer += this.buffer.slice(0, safeLen);
          this.buffer = this.buffer.slice(safeLen);
          break;
        }
      } else {
        const closeIdx = this.buffer.indexOf('</think>');
        if (closeIdx !== -1) {
          thought += this.buffer.slice(0, closeIdx);
          this.buffer = this.buffer.slice(closeIdx + 8);
          this.insideThink = false;
        } else {
          const safeLen = Math.max(0, this.buffer.length - 7);
          thought += this.buffer.slice(0, safeLen);
          this.buffer = this.buffer.slice(safeLen);
          break;
        }
      }
    }

    return { thought, answer };
  }

  flush(): { thought: string; answer: string } {
    const remainder = this.buffer;
    this.buffer = '';
    return this.insideThink ? { thought: remainder, answer: '' } : { thought: '', answer: remainder };
  }
}

export function createApp(options?: CreateAppOptions) {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  const resolveBaseUrl = () =>
    options?.upstreamBaseUrl?.trim().replace(/\/+$/, '') || getLlmBaseUrl();
  const resolveApiKey = () =>
    options?.apiKey?.trim() || getLlmApiKey();

  app.get('/api/health', (_req, res) => {
    const lunaConfigured = Boolean(
      options?.apiKey?.trim() || (process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '').trim()
    );
    const geminiConfigured = Boolean(
      options?.geminiApiKey?.trim() || (process.env.GEMINI_API_KEY || '').trim()
    );
    res.json({
      ok: true,
      model: LOCKED_MODEL,
      configured: lunaConfigured,
      models: {
        luna: { id: LOCKED_MODEL, configured: lunaConfigured },
        gemini: { id: GEMINI_MODEL, configured: geminiConfigured },
      },
    });
  });

  app.get('/api/models', async (_req, res) => {
    try {
      const apiKey = resolveApiKey();
      const baseUrl = resolveBaseUrl();
      cachedModelInfo = null;
      const info = await fetchUpstreamModels(baseUrl, apiKey);
      res.json(info);
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Streaming chat endpoint — supports Luna (OpenAI-compatible proxy) and Gemini (@google/genai)
  app.post('/api/chat/stream', async (req, res) => {
    const {
      messages,
      model,
      reasoningMode,
      responseTone,
      customInstructions,
      activeSkills,
      useWebSearch,
    } = req.body ?? {};
    const selectedModel = normalizeSelectedModel(model);
    const webSearchEnabled = useWebSearch !== false;

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    const recentMessages = (messages as IncomingMessage[]).slice(-24);
    if (recentMessages.some(usesPdfAttachment)) {
      res.status(415).json({ error: PDF_NOT_SUPPORTED });
      return;
    }

    const systemInstruction = buildSystemInstruction(
      responseTone,
      customInstructions,
      activeSkills
    );
    const openAiMessages: OpenAiMessage[] = [
      {
        role: 'system',
        content: systemInstruction,
      },
    ];

    for (const msg of recentMessages) {
      const content = buildOpenAiContent(msg);
      if (
        (typeof content === 'string' && content.length > 0) ||
        (Array.isArray(content) && content.length > 0)
      ) {
        openAiMessages.push({
          role: msg.role === 'assistant' ? 'assistant' : 'user',
          content,
        });
      }
    }

    if (openAiMessages.length <= 1) {
      res.status(400).json({ error: 'Message content cannot be empty.' });
      return;
    }

    const activeSkillNames = Array.isArray(activeSkills)
      ? (activeSkills as IncomingSkill[])
          .map((s) => (typeof s?.name === 'string' ? s.name.trim() : ''))
          .filter(Boolean)
          .slice(0, 4)
      : [];

    const lastUserMessage = [...recentMessages].reverse().find((m) => m.role === 'user');
    const attachmentCount = lastUserMessage?.attachments?.length ?? 0;

    const writeActivity = (activity: {
      id: string;
      kind: 'analyze' | 'skills' | 'research' | 'think' | 'tool' | 'write';
      label: string;
      detail?: string;
      queries?: string[];
      status: 'running' | 'done';
    }) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ activity })}\n\n`);
      }
    };

    const refByUrl = new Map<
      string,
      { id: string; index: number; title: string; url: string; domain: string; snippet?: string }
    >();

    const addSafeReference = (rawUrl?: string, rawTitle?: string, snippet?: string): boolean => {
      if (!rawUrl || typeof rawUrl !== 'string') return false;
      try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
        const safeUrl = parsed.toString();
        if (refByUrl.has(safeUrl)) return false;
        const domain = parsed.hostname.replace(/^www\./, '');
        const nextIndex = refByUrl.size + 1;
        refByUrl.set(safeUrl, {
          id: `ref-${nextIndex}`,
          index: nextIndex,
          title: (rawTitle?.trim() || domain).slice(0, 140),
          url: safeUrl,
          domain,
          snippet: snippet?.trim().slice(0, 180),
        });
        return true;
      } catch {
        return false;
      }
    };

    // Gemini server-side streaming branch (@google/genai)
    if (selectedModel === 'gemini') {
      let geminiApiKey: string;
      try {
        geminiApiKey = getGeminiApiKey(options);
      } catch (err) {
        const formatted = formatApiError(err);
        res.status(formatted.status).json({ error: formatted.message });
        return;
      }

      const geminiContents = openAiMessages
        .slice(1)
        .map((m) => ({
          role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
          parts: openAiContentToGeminiParts(m.content),
        }))
        .filter((entry) => entry.parts.length > 0);

      let clientDisconnected = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          clientDisconnected = true;
        }
      });

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      writeActivity({
        id: 'step-analyze',
        kind: 'analyze',
        label:
          attachmentCount > 0
            ? `Reviewing request and ${attachmentCount} attachment${attachmentCount === 1 ? '' : 's'}`
            : 'Understanding your request',
        detail:
          recentMessages.length > 1
            ? `Using ${Math.min(recentMessages.length, 24)} messages of conversation context`
            : undefined,
        status: 'done',
      });

      if (activeSkillNames.length > 0) {
        writeActivity({
          id: 'step-skills',
          kind: 'skills',
          label: `Applying ${activeSkillNames.length} workspace skill${activeSkillNames.length === 1 ? '' : 's'}`,
          detail: activeSkillNames.join(', '),
          status: 'done',
        });
      }

      writeActivity({
        id: 'step-research',
        kind: webSearchEnabled ? 'research' : 'think',
        label: webSearchEnabled ? 'Thinking & searching web' : 'Thinking through response',
        detail: webSearchEnabled
          ? 'Checking live web sources and reasoning with Gemini'
          : 'Analyzing with Gemini',
        status: 'running',
      });

      const thinkingLevel = resolveGeminiThinkingLevel(reasoningMode);
      const seenQueries = new Set<string>();
      let thoughtStartMs: number | null = null;
      let thoughtFinishedSent = false;
      let startedWriting = false;

      const emitGeminiThinkingDone = () => {
        if (thoughtStartMs !== null && !thoughtFinishedSent && !res.writableEnded) {
          thoughtFinishedSent = true;
          res.write(
            `data: ${JSON.stringify({ thinkingDurationMs: Math.max(300, Date.now() - thoughtStartMs) })}\n\n`
          );
        }
      };

      const markGeminiWritingStarted = () => {
        if (startedWriting) return;
        startedWriting = true;
        writeActivity({
          id: 'step-research',
          kind: webSearchEnabled ? 'research' : 'think',
          label:
            seenQueries.size > 0
              ? `Searched ${seenQueries.size} web ${seenQueries.size === 1 ? 'query' : 'queries'}`
              : refByUrl.size > 0
                ? `Reviewed ${refByUrl.size} web source${refByUrl.size === 1 ? '' : 's'}`
                : 'Completed reasoning',
          queries: seenQueries.size > 0 ? Array.from(seenQueries) : undefined,
          detail:
            refByUrl.size > 0
              ? `Grounded with ${refByUrl.size} verified source${refByUrl.size === 1 ? '' : 's'}`
              : undefined,
          status: 'done',
        });
        writeActivity({
          id: 'step-write',
          kind: 'write',
          label: 'Writing response',
          status: 'running',
        });
      };

      try {
        const stream = options?.geminiStreamOverride
          ? await options.geminiStreamOverride({
              model: GEMINI_MODEL,
              systemInstruction,
              contents: geminiContents,
              useWebSearch: webSearchEnabled,
              thinkingLevel,
            })
          : await createGeminiClient(geminiApiKey).models.generateContentStream({
              model: GEMINI_MODEL,
              contents: geminiContents,
              config: {
                systemInstruction,
                thinkingConfig: {
                  includeThoughts: true,
                  thinkingLevel,
                },
                ...(webSearchEnabled ? { tools: [{ googleSearch: {} }] } : {}),
              },
            });

        let finishReason: string | undefined;

        for await (const chunk of stream) {
          if (clientDisconnected || res.writableEnded) break;
          const candidate = chunk.candidates?.[0];
          const normalizedReason = normalizeGeminiFinishReason(candidate?.finishReason);
          if (normalizedReason) finishReason = normalizedReason;

          const grounding = candidate?.groundingMetadata;
          if (grounding) {
            let addedQueries = false;
            if (Array.isArray(grounding.webSearchQueries)) {
              for (const q of grounding.webSearchQueries) {
                if (typeof q === 'string' && q.trim() && !seenQueries.has(q.trim())) {
                  seenQueries.add(q.trim());
                  addedQueries = true;
                }
              }
            }
            let addedRefs = false;
            if (Array.isArray(grounding.groundingChunks)) {
              for (const gc of grounding.groundingChunks) {
                if (gc?.web?.uri && addSafeReference(gc.web.uri, gc.web.title)) {
                  addedRefs = true;
                }
              }
            }
            if (addedQueries && !res.writableEnded) {
              const allQueries = Array.from(seenQueries);
              res.write(`data: ${JSON.stringify({ searchQueries: allQueries })}\n\n`);
              writeActivity({
                id: 'step-research',
                kind: 'research',
                label: `Searching web (${allQueries.length})`,
                queries: allQueries,
                detail:
                  refByUrl.size > 0
                    ? `Found ${refByUrl.size} source${refByUrl.size === 1 ? '' : 's'} so far`
                    : 'Gathering grounded references',
                status: startedWriting ? 'done' : 'running',
              });
            }
            if (addedRefs && !res.writableEnded) {
              const allRefs = Array.from(refByUrl.values());
              res.write(`data: ${JSON.stringify({ references: allRefs })}\n\n`);
              writeActivity({
                id: 'step-research',
                kind: 'research',
                label:
                  seenQueries.size > 0
                    ? `Searched ${seenQueries.size} web ${seenQueries.size === 1 ? 'query' : 'queries'}`
                    : `Reading ${allRefs.length} web source${allRefs.length === 1 ? '' : 's'}`,
                queries: seenQueries.size > 0 ? Array.from(seenQueries) : undefined,
                detail: `Reviewing ${allRefs.length} grounded source${allRefs.length === 1 ? '' : 's'}`,
                status: startedWriting ? 'done' : 'running',
              });
            }
          }

          const parts = candidate?.content?.parts;
          if (Array.isArray(parts) && parts.length > 0) {
            for (const part of parts) {
              if (!part?.text) continue;
              if (part.thought) {
                if (thoughtStartMs === null) {
                  thoughtStartMs = Date.now();
                  writeActivity({
                    id: 'step-think',
                    kind: 'think',
                    label: 'Reasoning through key steps',
                    detail: 'Synthesizing structure and checking edge cases',
                    status: 'running',
                  });
                }
                res.write(`data: ${JSON.stringify({ thoughtDelta: part.text })}\n\n`);
              } else {
                if (thoughtStartMs !== null && !thoughtFinishedSent) {
                  writeActivity({
                    id: 'step-think',
                    kind: 'think',
                    label: 'Reasoning complete',
                    status: 'done',
                  });
                }
                emitGeminiThinkingDone();
                markGeminiWritingStarted();
                res.write(`data: ${JSON.stringify({ delta: part.text })}\n\n`);
              }
            }
          } else if (typeof chunk.text === 'string' && chunk.text.length > 0) {
            emitGeminiThinkingDone();
            markGeminiWritingStarted();
            res.write(`data: ${JSON.stringify({ delta: chunk.text })}\n\n`);
          }
        }

        emitGeminiThinkingDone();
        if (startedWriting) {
          writeActivity({
            id: 'step-write',
            kind: 'write',
            label: 'Response drafted',
            status: 'done',
          });
        } else {
          writeActivity({
            id: 'step-research',
            kind: webSearchEnabled ? 'research' : 'think',
            label: 'Completed analysis',
            status: 'done',
          });
        }
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(chatTerminalFrame(finishReason))}\n\n`);
          res.end();
        }
      } catch (err) {
        if (clientDisconnected) {
          if (!res.writableEnded) res.end();
          return;
        }
        const formatted = formatApiError(err);
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
          res.end();
        }
      }
      return;
    }

    let apiKey: string;
    try {
      apiKey = resolveApiKey();
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    const baseUrl = resolveBaseUrl();
    const upstreamController = new AbortController();
    // Use res.on('close') (not req.on('close')): in Node.js 18+, req emits 'close'
    // as soon as express.json() finishes reading the POST body, which would immediately
    // abort the upstream fetch before any response is streamed.
    res.on('close', () => {
      if (!res.writableEnded) {
        upstreamController.abort();
      }
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    writeActivity({
      id: 'step-analyze',
      kind: 'analyze',
      label:
        attachmentCount > 0
          ? `Reviewing request and ${attachmentCount} attachment${attachmentCount === 1 ? '' : 's'}`
          : 'Understanding your request',
      detail:
        recentMessages.length > 1
          ? `Using ${Math.min(recentMessages.length, 24)} messages of conversation context`
          : undefined,
      status: 'done',
    });

    if (activeSkillNames.length > 0) {
      writeActivity({
        id: 'step-skills',
        kind: 'skills',
        label: `Applying ${activeSkillNames.length} workspace skill${activeSkillNames.length === 1 ? '' : 's'}`,
        detail: activeSkillNames.join(', '),
        status: 'done',
      });
    }

    writeActivity({
      id: 'step-think',
      kind: 'think',
      label: 'Thinking & analyzing context',
      detail: 'Evaluating intent and organizing answer structure',
      status: 'running',
    });

    let thoughtStartMs: number | null = null;
    let thoughtFinishedSent = false;
    let startedWriting = false;
    const splitter = new ThinkTagSplitter();

    const emitThinkingDoneIfNeeded = () => {
      if (thoughtStartMs !== null && !thoughtFinishedSent && !res.writableEnded) {
        thoughtFinishedSent = true;
        res.write(
          `data: ${JSON.stringify({ thinkingDurationMs: Math.max(300, Date.now() - thoughtStartMs) })}\n\n`
        );
      }
    };

    const markLunaWritingStarted = () => {
      if (startedWriting) return;
      startedWriting = true;
      writeActivity({
        id: 'step-think',
        kind: 'think',
        label: 'Analysis complete',
        status: 'done',
      });
      writeActivity({
        id: 'step-write',
        kind: 'write',
        label: 'Writing response',
        status: 'running',
      });
    };

    try {
      const upstream = await fetchLunaCompletionWithFailover({
        baseUrl,
        apiKey,
        messages: openAiMessages,
        stream: true,
        signal: upstreamController.signal,
      });

      if (!upstream.ok) {
        let detail = `Upstream error (${upstream.status})`;
        try {
          const errJson = (await upstream.json()) as { error?: { message?: string } | string };
          if (typeof errJson.error === 'string') {
            detail = errJson.error;
          } else if (errJson.error?.message) {
            detail = errJson.error.message;
          }
        } catch {
          // Keep status fallback
        }
        const err = new Error(detail) as Error & { statusCode?: number };
        err.statusCode = upstream.status;
        throw err;
      }

      const contentType = upstream.headers.get('content-type') || '';

      // Handle non-SSE JSON fallback if the proxy returns a single JSON completion
      if (contentType.includes('application/json')) {
        const payload = (await upstream.json()) as {
          error?: { message?: string } | string;
          choices?: Array<{
            finish_reason?: string | null;
            message?: {
              content?: string;
              reasoning_content?: string;
              reasoning?: string;
            };
          }>;
          citations?: string[];
        };
        if (payload?.error) {
          throw new Error(
            typeof payload.error === 'string'
              ? payload.error
              : payload.error.message || 'Upstream completion error.'
          );
        }
        const choice = payload?.choices?.[0];
        const msg = choice?.message;
        const reasoning = msg?.reasoning_content || msg?.reasoning;
        if (reasoning && !res.writableEnded) {
          res.write(`data: ${JSON.stringify({ thoughtDelta: reasoning })}\n\n`);
          res.write(`data: ${JSON.stringify({ thinkingDurationMs: 1200 })}\n\n`);
        }
        if (msg?.content && !res.writableEnded) {
          const split = splitter.push(msg.content);
          const tail = splitter.flush();
          const fullThought = split.thought + tail.thought;
          const fullAnswer = split.answer + tail.answer;
          if (fullThought) {
            res.write(`data: ${JSON.stringify({ thoughtDelta: fullThought })}\n\n`);
            res.write(`data: ${JSON.stringify({ thinkingDurationMs: 1200 })}\n\n`);
          }
          if (fullAnswer) {
            markLunaWritingStarted();
            res.write(`data: ${JSON.stringify({ delta: fullAnswer })}\n\n`);
          }
        }
        if (Array.isArray(payload?.citations)) {
          let added = false;
          for (const url of payload.citations) {
            if (addSafeReference(url)) added = true;
          }
          if (added && !res.writableEnded) {
            const refs = Array.from(refByUrl.values());
            writeActivity({
              id: 'step-research',
              kind: 'research',
              label: `Reviewed ${refs.length} web source${refs.length === 1 ? '' : 's'}`,
              status: 'done',
            });
            res.write(`data: ${JSON.stringify({ references: refs })}\n\n`);
          }
        }
        if (startedWriting) {
          writeActivity({
            id: 'step-write',
            kind: 'write',
            label: 'Response drafted',
            status: 'done',
          });
        } else {
          writeActivity({
            id: 'step-think',
            kind: 'think',
            label: 'Analysis complete',
            status: 'done',
          });
        }
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(chatTerminalFrame(msg ? choice?.finish_reason : undefined))}\n\n`);
          res.end();
        }
        return;
      }

      if (!upstream.body) {
        throw new Error('Upstream response stream was empty.');
      }

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let sawDoneMarker = false;
      let finishReason: string | undefined;

      const processSseLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) return;
        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') {
          sawDoneMarker = true;
          return;
        }
        if (!dataStr) return;

        try {
          const parsed = JSON.parse(dataStr) as {
            error?: { message?: string } | string;
            choices?: Array<{
              text?: string;
              finish_reason?: string | null;
              message?: {
                content?: string | null;
                reasoning_content?: string | null;
                reasoning?: string | null;
              };
              delta?: {
                content?: string | null;
                reasoning_content?: string | null;
                reasoning?: string | null;
                thinking?: string | null;
                annotations?: Array<{
                  url_citation?: { url?: string; title?: string; content?: string };
                }>;
              };
            }>;
            citations?: string[];
          };

          if (parsed.error) {
            const msg =
              typeof parsed.error === 'string'
                ? parsed.error
                : parsed.error.message || 'Upstream streaming error.';
            throw new Error(msg);
          }

          const choice = parsed.choices?.[0];
          if (typeof choice?.finish_reason === 'string') finishReason = choice.finish_reason;
          const delta = choice?.delta;
          const reasoningChunk =
            delta?.reasoning_content ||
            delta?.reasoning ||
            delta?.thinking ||
            choice?.message?.reasoning_content ||
            choice?.message?.reasoning ||
            '';

          if (reasoningChunk) {
            if (thoughtStartMs === null) thoughtStartMs = Date.now();
            res.write(`data: ${JSON.stringify({ thoughtDelta: reasoningChunk })}\n\n`);
          }

          const contentChunk =
            typeof delta?.content === 'string'
              ? delta.content
              : typeof choice?.message?.content === 'string'
                ? choice.message.content
                : typeof choice?.text === 'string'
                  ? choice.text
                  : '';

          if (contentChunk.length > 0) {
            const { thought, answer } = splitter.push(contentChunk);
            if (thought) {
              if (thoughtStartMs === null) thoughtStartMs = Date.now();
              res.write(`data: ${JSON.stringify({ thoughtDelta: thought })}\n\n`);
            }
            if (answer) {
              emitThinkingDoneIfNeeded();
              markLunaWritingStarted();
              res.write(`data: ${JSON.stringify({ delta: answer })}\n\n`);
            }
          }

          // Collect optional web citations/annotations if emitted by the proxy
          let addedRef = false;
          if (Array.isArray(parsed.citations)) {
            for (const url of parsed.citations) {
              if (addSafeReference(url)) addedRef = true;
            }
          }
          if (Array.isArray(delta?.annotations)) {
            for (const ann of delta.annotations) {
              const cit = ann.url_citation;
              if (cit?.url && addSafeReference(cit.url, cit.title, cit.content)) {
                addedRef = true;
              }
            }
          }
          if (addedRef) {
            const refs = Array.from(refByUrl.values());
            writeActivity({
              id: 'step-research',
              kind: 'research',
              label: `Reviewed ${refs.length} web source${refs.length === 1 ? '' : 's'}`,
              status: startedWriting ? 'done' : 'running',
            });
            res.write(`data: ${JSON.stringify({ references: refs })}\n\n`);
          }
        } catch (parseErr) {
          if (parseErr instanceof SyntaxError) {
            // Skip partial or malformed keep-alive frames
            return;
          }
          throw parseErr;
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (res.writableEnded) break;

        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split(/\r?\n/);
        sseBuffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          processSseLine(rawLine);
        }
      }

      sseBuffer += decoder.decode();
      if (sseBuffer.trim() && !res.writableEnded) {
        for (const rawLine of sseBuffer.split(/\r?\n/)) {
          processSseLine(rawLine);
        }
      }

      // Flush any trailing buffered characters from ThinkTagSplitter
      const tail = splitter.flush();
      if (tail.thought && !res.writableEnded) {
        if (thoughtStartMs === null) thoughtStartMs = Date.now();
        res.write(`data: ${JSON.stringify({ thoughtDelta: tail.thought })}\n\n`);
      }
      if (tail.answer && !res.writableEnded) {
        emitThinkingDoneIfNeeded();
        markLunaWritingStarted();
        res.write(`data: ${JSON.stringify({ delta: tail.answer })}\n\n`);
      }
      emitThinkingDoneIfNeeded();
      if (startedWriting) {
        writeActivity({
          id: 'step-write',
          kind: 'write',
          label: 'Response drafted',
          status: 'done',
        });
      } else {
        writeActivity({
          id: 'step-think',
          kind: 'think',
          label: 'Analysis complete',
          status: 'done',
        });
      }

      if (!res.writableEnded) {
        const terminal = chatTerminalFrame(finishReason, sawDoneMarker);
        res.write(`data: ${JSON.stringify(terminal)}\n\n`);
        res.end();
      }
    } catch (err) {
      if (upstreamController.signal.aborted) {
        if (!res.writableEnded) res.end();
        return;
      }
      const formatted = formatApiError(err);
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
        res.end();
      }
    }
  });

  // Concise AI conversation title generator for automatic chat renaming
  app.post('/api/chat/title', async (req, res) => {
    const { messages, model } = req.body ?? {};
    const selectedModel = normalizeSelectedModel(model);

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'Messages are required to generate a conversation title.' });
      return;
    }

    const snippet = (messages as Array<{ role?: string; content?: string }>)
      .filter((m) => typeof m?.content === 'string' && m.content.trim().length > 0)
      .slice(-6)
      .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${String(m.content).trim().slice(0, 500)}`)
      .join('\n');

    if (!snippet) {
      res.json({ title: 'New Conversation' });
      return;
    }

    const fallbackSource =
      (messages as Array<{ role?: string; content?: string }>)
        .find((m) => m?.role === 'user' && typeof m.content === 'string' && m.content.trim())
        ?.content ?? 'New Conversation';
    const fallbackTitle = sanitizeConversationTitle(fallbackSource, 'New Conversation');

    try {
      const rawTitle = await callModelRawCompletion(
        selectedModel,
        'Generate a concise, clear conversation title (3 to 7 words, title case, no quotes, no trailing punctuation, no prefix like "Title:"). Capture the main topic of the conversation.',
        `Conversation excerpt:\n${snippet}`,
        options,
        { expectJson: false, lowLatency: true }
      );
      const title = sanitizeConversationTitle(rawTitle, fallbackTitle);
      res.json({ title });
    } catch {
      res.json({ title: fallbackTitle });
    }
  });

  // Structured Document Studio generator / refiner (supports Luna and Gemini)
  app.post('/api/tools/document', async (req, res) => {
    const {
      model,
      prompt,
      existingContent,
      refinementInstruction,
      conversationContext,
      attachments,
    } = req.body ?? {};
    const selectedModel = normalizeSelectedModel(model);
    const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';
    const contextBlock =
      typeof conversationContext === 'string' && conversationContext.trim().length > 0
        ? `\n\nRecent conversation context:\n${conversationContext.trim().slice(0, 5000)}`
        : '';

    if (!promptText && !refinementInstruction) {
      res.status(400).json({ error: 'Please describe the document you want to draft or refine.' });
      return;
    }

    try {
      const userContent = buildOpenAiContent({
        role: 'user',
        content: existingContent
          ? `Refine the following document according to this instruction:\n${String(refinementInstruction || promptText).slice(0, 4000)}\n\nExisting document:\n${String(existingContent).slice(0, 24000)}`
          : `Write a complete, polished, publication-ready document for the following request:\n${promptText}${contextBlock}`,
        attachments: Array.isArray(attachments) ? attachments : [],
      });

      const parsed = await callModelJsonCompletion(
        selectedModel,
        `You are an expert editor and document writer. Return a JSON object with exact keys:
- "title": string (clear document title)
- "subtitle": string (short 1-line subtitle or metadata line)
- "category": string (Brief, Memo, Report, Guide, or Proposal)
- "summary": string (one concise sentence summarizing the document or what changed)
- "content": string (full document body in clean Markdown with ## section headings, without repeating the main title as H1)`,
        userContent,
        options
      );

      res.json({
        title: String(parsed.title || 'Untitled Document').slice(0, 160),
        subtitle: String(parsed.subtitle || '').slice(0, 220),
        category: String(parsed.category || 'Document').slice(0, 40),
        summary: String(parsed.summary || 'Your document is ready in Doc Studio.'),
        content: String(parsed.content || ''),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Structured Presentation / PPT Deck Designer & Refiner (supports Luna and Gemini)
  app.post('/api/tools/slides', async (req, res) => {
    const {
      model,
      prompt,
      slideCount,
      theme,
      attachments,
      existingSlides,
      refinementInstruction,
      conversationContext,
    } = req.body ?? {};
    const selectedModel = normalizeSelectedModel(model);
    const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';
    const targetSlides = Math.min(10, Math.max(4, Number(slideCount) || 6));
    const contextBlock =
      typeof conversationContext === 'string' && conversationContext.trim().length > 0
        ? `\n\nRecent conversation context:\n${conversationContext.trim().slice(0, 5000)}`
        : '';

    if (!promptText && !refinementInstruction) {
      res.status(400).json({ error: 'Please describe the presentation topic.' });
      return;
    }

    try {
      const requestBody =
        existingSlides && refinementInstruction
          ? `Revise the following presentation deck to address every review comment cleanly while keeping strong visual variety:\n\nReview comments:\n${String(refinementInstruction).slice(0, 4000)}\n\nCurrent slides JSON:\n${JSON.stringify(existingSlides).slice(0, 24000)}`
          : `Design a crisp, executive-ready ${targetSlides}-slide presentation deck about:\n${promptText}${contextBlock}`;

      const userContent = buildOpenAiContent({
        role: 'user',
        content: requestBody,
        attachments: Array.isArray(attachments) ? attachments : [],
      });

      const parsed = await callModelJsonCompletion(
        selectedModel,
        `You are a presentation designer. Return a JSON object with exact keys:
- "title": string
- "subtitle": string
- "summary": string (one concise sentence for the chat feed)
- "suggestedTheme": "editorial" | "executive" | "minimal" | "warm"
- "slides": array of slide objects, each with:
  - "layout": "title" | "bullets" | "two-column" | "metrics" | "quote" | "closing"
  - "title": string
  - "subtitle"?: string
  - "bullets"?: string[] (max 4 concise bullets, <= 16 words each)
  - "rightTitle"?: string
  - "rightBullets"?: string[]
  - "metrics"?: Array<{"label": string, "value": string, "note"?: string}>
  - "quote"?: string
  - "quoteAuthor"?: string
  - "speakerNotes"?: string
Start with "title", mix layouts, and end with "closing".`,
        userContent,
        options
      );

      const validThemes = new Set(['editorial', 'executive', 'minimal', 'warm']);
      const validLayouts = new Set(['title', 'bullets', 'two-column', 'metrics', 'quote', 'closing']);
      const suggested = String(parsed.suggestedTheme || '');
      const chosenTheme = validThemes.has(theme)
        ? theme
        : validThemes.has(suggested)
          ? suggested
          : 'editorial';

      const slides = Array.isArray(parsed.slides)
        ? parsed.slides.slice(0, 12).map((s: Record<string, unknown>, idx: number) => ({
            id: `slide-${Date.now()}-${idx}`,
            layout: validLayouts.has(String(s.layout))
              ? String(s.layout)
              : idx === 0
                ? 'title'
                : 'bullets',
            title: String(s.title || `Slide ${idx + 1}`).slice(0, 120),
            subtitle: s.subtitle ? String(s.subtitle).slice(0, 180) : undefined,
            bullets: Array.isArray(s.bullets)
              ? s.bullets.slice(0, 6).map((b) => String(b).slice(0, 180))
              : undefined,
            rightTitle: s.rightTitle ? String(s.rightTitle).slice(0, 80) : undefined,
            rightBullets: Array.isArray(s.rightBullets)
              ? s.rightBullets.slice(0, 6).map((b) => String(b).slice(0, 180))
              : undefined,
            metrics: Array.isArray(s.metrics)
              ? s.metrics.slice(0, 4).map((m: Record<string, unknown>) => ({
                  label: String(m.label || '').slice(0, 60),
                  value: String(m.value || '').slice(0, 32),
                  note: m.note ? String(m.note).slice(0, 80) : undefined,
                }))
              : undefined,
            quote: s.quote ? String(s.quote).slice(0, 260) : undefined,
            quoteAuthor: s.quoteAuthor ? String(s.quoteAuthor).slice(0, 80) : undefined,
            speakerNotes: s.speakerNotes ? String(s.speakerNotes).slice(0, 500) : undefined,
          }))
        : [];

      res.json({
        title: String(parsed.title || 'Presentation Deck').slice(0, 140),
        subtitle: String(parsed.subtitle || '').slice(0, 200),
        summary: String(parsed.summary || 'Your PPT deck is ready in Slides Studio.'),
        theme: chosenTheme,
        slides,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Visual / Vector Artwork & Diagram Studio (supports Luna and Gemini)
  app.post('/api/tools/visual', async (req, res) => {
    const {
      model,
      prompt,
      style,
      aspectRatio,
      existingSvg,
      refinementInstruction,
      conversationContext,
    } = req.body ?? {};
    const selectedModel = normalizeSelectedModel(model);
    const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 4000) : '';
    const validRatios = new Set(['1:1', '16:9', '4:3']);
    const ratio = (validRatios.has(aspectRatio) ? aspectRatio : '4:3') as '1:1' | '16:9' | '4:3';
    const chosenStyle =
      typeof style === 'string' && style.trim() ? style.trim().slice(0, 60) : 'Editorial Vector';
    const contextBlock =
      typeof conversationContext === 'string' && conversationContext.trim().length > 0
        ? `\n\nRecent conversation context:\n${conversationContext.trim().slice(0, 4000)}`
        : '';

    if (!promptText && !refinementInstruction) {
      res.status(400).json({ error: 'Please describe the image, illustration, or diagram to create.' });
      return;
    }

    const viewBox =
      ratio === '1:1' ? '0 0 800 800' : ratio === '16:9' ? '0 0 1200 675' : '0 0 960 720';

    const contentPrompt =
      existingSvg && refinementInstruction
        ? `Update this SVG visual (${chosenStyle} style, viewBox="${viewBox}") to address these review annotations:\n${String(refinementInstruction).slice(0, 4000)}\n\nOriginal request: ${promptText}\n\nExisting SVG:\n${String(existingSvg).slice(0, 18000)}`
        : `Design a rich, art-directed SVG visual (${chosenStyle} style, viewBox="${viewBox}") for: ${promptText}${contextBlock}`;

    try {
      const parsed = await callModelJsonCompletion(
        selectedModel,
        `You are a senior visual designer crafting clean, refined SVG artwork and diagrams. Produce valid, self-contained <svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"> markup with layered gradients, geometric composition, balanced whitespace, and cohesive color harmony (4-5 colors). NEVER include <script>, <foreignObject>, external URLs, or event handlers.
Return a JSON object with exact keys:
- "title": string (short 2-5 word artwork title)
- "summary": string (one concise sentence for the chat feed)
- "palette": string[] (4 to 5 hex colors used in the SVG)
- "svgMarkup": string (complete self-contained <svg ...>...</svg> markup)`,
        contentPrompt,
        options
      );

      const safeSvg = sanitizeSvgMarkup(String(parsed.svgMarkup || ''), ratio);
      const palette = Array.isArray(parsed.palette)
        ? parsed.palette
            .map((c: unknown) => String(c))
            .filter((c: string) => /^#[0-9A-Fa-f]{3,8}$/.test(c))
            .slice(0, 6)
        : ['#F5F5F4', '#0F766E', '#171717'];

      res.json({
        title: String(parsed.title || 'Generated Image').slice(0, 100),
        summary: String(parsed.summary || 'Your image is ready in Image Studio.'),
        style: chosenStyle,
        aspectRatio: ratio,
        palette,
        svgMarkup: safeSvg,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Interactive HTML Page / Prototype Builder & Refiner (supports Luna and Gemini)
  app.post('/api/tools/html', async (req, res) => {
    const {
      model,
      prompt,
      existingHtml,
      refinementInstruction,
      conversationContext,
      attachments,
    } = req.body ?? {};
    const selectedModel = normalizeSelectedModel(model);
    const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';
    const contextBlock =
      typeof conversationContext === 'string' && conversationContext.trim().length > 0
        ? `\n\nRecent conversation context (use this to understand what prototype the user wants):\n${conversationContext.trim().slice(0, 5000)}`
        : '';

    if (!promptText && !refinementInstruction) {
      res.status(400).json({ error: 'Please describe the HTML page or prototype you want to build.' });
      return;
    }

    try {
      const requestBody =
        existingHtml && refinementInstruction
          ? `Revise the following single-file HTML page to address every review comment cleanly:\n\nReview comments:\n${String(refinementInstruction).slice(0, 4000)}\n\nExisting HTML:\n${String(existingHtml).slice(0, 30000)}`
          : `Build a polished, responsive, self-contained single-file HTML5 document (with inline <style> and optional vanilla <script> interactivity) for:\n${promptText}${contextBlock}`;

      const userContent = buildOpenAiContent({
        role: 'user',
        content: requestBody,
        attachments: Array.isArray(attachments) ? attachments : [],
      });

      const rawOutput = await callModelRawCompletion(
        selectedModel,
        `You are a senior frontend designer creating clean, responsive, self-contained HTML5 prototypes, landing cards, interactive tools, and visual pages. Use crisp typography, generous whitespace, modern CSS inside <style>, and lightweight vanilla JS inside <script> when interactivity helps. Do NOT rely on external CDN scripts or broken external image URLs. Never include <base> tags or meta-refresh redirects.
Return a JSON object with exact keys:
- "title": string (short descriptive page title)
- "subtitle": string (brief 1-line description of what this HTML page does)
- "summary": string (one concise sentence for the chat thread)
- "html": string (complete self-contained <!doctype html> document with inline CSS and optional JS)`,
        userContent,
        options,
        { expectJson: true }
      );

      const extracted = extractHtmlToolPayload(rawOutput, promptText);
      res.json(extracted);
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      plugins: [
        {
          name: 'disable-hmr-client-ws',
          transform(code, id) {
            if (
              id.endsWith('/vite/dist/client/client.mjs') ||
              id.endsWith('\\vite\\dist\\client\\client.mjs') ||
              id === '/@vite/client'
            ) {
              return code.replace(
                /transport\.connect\(createHMRHandler\(handleMessage\)\);?/g,
                '/* HMR WebSocket disabled */'
              );
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Luma server listening on http://0.0.0.0:${PORT} (model: ${LOCKED_MODEL})`);
  });
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
