import type { ThinkingLevel } from '@google/genai';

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
      groundingSupports?: Array<{
        confidenceScores?: number[];
        groundingChunkIndices?: number[];
        segment?: {
          startIndex?: number;
          endIndex?: number;
          partIndex?: number;
          text?: string;
        };
      }>;
    };
  }>;
}

export interface CreateAppOptions {
  /** Test-only override allowing a local loopback fake upstream without weakening env SSRF checks. */
  upstreamBaseUrl?: string;
  /** Explicit upstream idle/inactivity timeout in milliseconds (defaults under Bun's 120s SSE idleTimeout). */
  upstreamTimeoutMs?: number;
  /** Test-only override so automated tests never require or mutate real API keys. */
  apiKey?: string;
  /** Test-only override for GEMINI_API_KEY. */
  geminiApiKey?: string;
  /** Test-only override for Gemini streaming so unit tests never call external APIs. */
  geminiStreamOverride?: (params: {
    model: string;
    systemInstruction: string;
    contents: Array<{
      role: 'user' | 'model';
      parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
    }>;
    useWebSearch?: boolean;
    thinkingLevel?: ThinkingLevel;
    abortSignal?: AbortSignal;
  }) => AsyncIterable<GeminiStreamChunkLike> | Promise<AsyncIterable<GeminiStreamChunkLike>>;
  /** Test-only override for Gemini non-stream completion so automated tests never hit external Google APIs. */
  geminiCompletionOverride?: (params: {
    model: string;
    systemInstruction: string;
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
  }) => Promise<string>;
}

export interface IncomingAttachment {
  name?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
}

export interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: IncomingAttachment[];
}

export type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAiContentPart[];
}

export interface IncomingSkill {
  name?: string;
  slug?: string;
  instructions?: string;
}

export interface ActivityPayload {
  id: string;
  kind: 'analyze' | 'skills' | 'research' | 'think' | 'tool' | 'write';
  label: string;
  detail?: string;
  queries?: string[];
  status: 'running' | 'done' | 'stopped' | 'interrupted' | 'failed';
}

export interface ReferenceItem {
  id: string;
  index: number;
  title: string;
  url: string;
  domain: string;
  snippet?: string;
}

export interface CitationSupportPayload {
  id: string;
  text: string;
  sourceIds: string[];
  sourceUrls?: string[];
  startIndex?: number;
  endIndex?: number;
}

export interface ChatStreamEmitter {
  send: (payload: unknown) => void;
  end: () => void;
  isClosed: () => boolean;
  onAbort: (cb: () => void) => () => void;
}
