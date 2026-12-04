import { sanitizeSvgMarkup } from '../utils/svgSanitizer';
import { sanitizeConversationTitle } from '../utils/chatLogic';
import {
  buildOpenAiContent,
  buildSystemInstruction,
  callModelJsonCompletion,
  callModelRawCompletion,
  clearCachedModelInfo,
  createGeminiClient,
  extractHtmlToolPayload,
  fetchLunaCompletionWithFailover,
  fetchUpstreamModels,
  formatApiError,
  GEMINI_MODEL,
  getGeminiApiKey,
  getLlmApiKey,
  getLlmBaseUrl,
  LOCKED_MODEL,
  normalizeGeminiFinishReason,
  normalizeSelectedModel,
  openAiContentToGeminiParts,
  PDF_NOT_SUPPORTED,
  resolveGeminiThinkingLevel,
  usesPdfAttachment,
} from './providers';
import { chatTerminalFrame, isStreamCompleteSuccess, ThinkTagSplitter } from './sse';
import type {
  ActivityPayload,
  ChatStreamEmitter,
  CreateAppOptions,
  GeminiStreamChunkLike,
  IncomingMessage,
  IncomingSkill,
  OpenAiMessage,
  ReferenceItem,
} from './types';

export interface JsonResult {
  status: number;
  json: Record<string, unknown>;
}

export function handleHealth(options?: CreateAppOptions): JsonResult {
  const lunaConfigured = Boolean(
    options?.apiKey?.trim() || (process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '').trim()
  );
  const geminiConfigured = Boolean(
    options?.geminiApiKey?.trim() || (process.env.GEMINI_API_KEY || '').trim()
  );
  return {
    status: 200,
    json: {
      ok: true,
      model: LOCKED_MODEL,
      configured: lunaConfigured,
      models: {
        luna: { id: LOCKED_MODEL, configured: lunaConfigured },
        gemini: { id: GEMINI_MODEL, configured: geminiConfigured },
      },
    },
  };
}

export async function handleModels(options?: CreateAppOptions): Promise<JsonResult> {
  try {
    const apiKey = getLlmApiKey(options);
    const baseUrl = getLlmBaseUrl(options);
    clearCachedModelInfo();
    const info = await fetchUpstreamModels(baseUrl, apiKey);
    return { status: 200, json: info };
  } catch (err) {
    const formatted = formatApiError(err);
    return { status: formatted.status, json: { error: formatted.message } };
  }
}

export type PreparedChatStream =
  | { ok: false; status: number; error: string }
  | { ok: true; runStream: (emitter: ChatStreamEmitter) => Promise<void> };

export function prepareChatStream(
  rawBody: unknown,
  options?: CreateAppOptions
): PreparedChatStream {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const {
    messages,
    model,
    reasoningMode,
    responseTone,
    customInstructions,
    activeSkills,
    useWebSearch,
  } = body;

  const selectedModel = normalizeSelectedModel(model);
  const webSearchEnabled = useWebSearch !== false;

  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: false, status: 400, error: 'At least one message is required.' };
  }

  const recentMessages = (messages as IncomingMessage[]).slice(-24);
  if (recentMessages.some(usesPdfAttachment)) {
    return { ok: false, status: 415, error: PDF_NOT_SUPPORTED };
  }

  const systemInstruction = buildSystemInstruction(
    typeof responseTone === 'string' ? responseTone : undefined,
    typeof customInstructions === 'string' ? customInstructions : undefined,
    Array.isArray(activeSkills) ? (activeSkills as IncomingSkill[]) : undefined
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
    return { ok: false, status: 400, error: 'Message content cannot be empty.' };
  }

  const activeSkillNames = Array.isArray(activeSkills)
    ? (activeSkills as IncomingSkill[])
        .map((s) => (typeof s?.name === 'string' ? s.name.trim() : ''))
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const lastUserMessage = [...recentMessages].reverse().find((m) => m.role === 'user');
  const attachmentCount = lastUserMessage?.attachments?.length ?? 0;

  if (selectedModel === 'gemini') {
    let geminiApiKey: string;
    try {
      geminiApiKey = getGeminiApiKey(options);
    } catch (err) {
      const formatted = formatApiError(err);
      return { ok: false, status: formatted.status, error: formatted.message };
    }

    const geminiContents = openAiMessages
      .slice(1)
      .map((m) => ({
        role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
        parts: openAiContentToGeminiParts(m.content),
      }))
      .filter((entry) => entry.parts.length > 0);

    return {
      ok: true,
      runStream: async (emitter: ChatStreamEmitter) => {
        const writeActivity = (activity: ActivityPayload) => {
          if (!emitter.isClosed()) {
            emitter.send({ activity });
          }
        };

        const refByUrl = new Map<string, ReferenceItem>();
        const addSafeReference = (
          rawUrl?: string,
          rawTitle?: string,
          snippet?: string
        ): boolean => {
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

        const geminiController = new AbortController();
        let clientDisconnected = false;
        let activeIterator: AsyncIterator<GeminiStreamChunkLike> | null = null;

        const unsubscribeAbort = emitter.onAbort(() => {
          clientDisconnected = true;
          geminiController.abort();
          if (activeIterator && typeof activeIterator.return === 'function') {
            void Promise.resolve(activeIterator.return(undefined)).catch(() => {});
          }
        });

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

        // Only report what is genuinely known at start; never invent web search activity beforehand
        writeActivity({
          id: 'step-prepare',
          kind: 'analyze',
          label: 'Preparing answer',
          status: 'running',
        });

        const thinkingLevel = resolveGeminiThinkingLevel(reasoningMode);
        const seenQueries = new Set<string>();
        let prepareFinished = false;
        let thoughtStartMs: number | null = null;
        let thoughtFinishedSent = false;
        let startedResearch = false;
        let startedWriting = false;

        const finishPrepareIfNeeded = () => {
          if (prepareFinished) return;
          prepareFinished = true;
          writeActivity({
            id: 'step-prepare',
            kind: 'analyze',
            label: 'Preparing answer',
            status: 'done',
          });
        };

        const emitGeminiThinkingDone = () => {
          if (thoughtStartMs !== null && !thoughtFinishedSent && !emitter.isClosed()) {
            thoughtFinishedSent = true;
            writeActivity({
              id: 'step-think',
              kind: 'think',
              label: 'Thinking',
              status: 'done',
            });
            emitter.send({ thinkingDurationMs: Math.max(300, Date.now() - thoughtStartMs) });
          }
        };

        const markGeminiWritingStarted = () => {
          if (startedWriting) return;
          finishPrepareIfNeeded();
          startedWriting = true;
          if (startedResearch) {
            writeActivity({
              id: 'step-research',
              kind: 'research',
              label:
                seenQueries.size > 0
                  ? `Searching · ${seenQueries.size} ${seenQueries.size === 1 ? 'query' : 'queries'}`
                  : `Found ${refByUrl.size} ${refByUrl.size === 1 ? 'source' : 'sources'}`,
              queries: seenQueries.size > 0 ? Array.from(seenQueries) : undefined,
              detail:
                refByUrl.size > 0
                  ? `Returned ${refByUrl.size} ${refByUrl.size === 1 ? 'source' : 'sources'}`
                  : undefined,
              status: 'done',
            });
          }
          writeActivity({
            id: 'step-write',
            kind: 'write',
            label: 'Writing answer',
            status: 'running',
          });
        };

        const activeStepId = (): { id: string; kind: ActivityPayload['kind']; label: string } => {
          if (startedWriting) {
            return { id: 'step-write', kind: 'write', label: 'Writing answer' };
          }
          if (startedResearch) {
            return {
              id: 'step-research',
              kind: 'research',
              label:
                seenQueries.size > 0
                  ? `Searching · ${seenQueries.size} ${seenQueries.size === 1 ? 'query' : 'queries'}`
                  : `Found ${refByUrl.size} ${refByUrl.size === 1 ? 'source' : 'sources'}`,
            };
          }
          if (thoughtStartMs !== null && !thoughtFinishedSent) {
            return { id: 'step-think', kind: 'think', label: 'Thinking' };
          }
          return { id: 'step-prepare', kind: 'analyze', label: 'Preparing answer' };
        };

        try {
          const stream = options?.geminiStreamOverride
            ? await options.geminiStreamOverride({
                model: GEMINI_MODEL,
                systemInstruction,
                contents: geminiContents,
                useWebSearch: webSearchEnabled,
                thinkingLevel,
                abortSignal: geminiController.signal,
              })
            : await createGeminiClient(geminiApiKey).models.generateContentStream({
                model: GEMINI_MODEL,
                contents: geminiContents,
                config: {
                  systemInstruction,
                  abortSignal: geminiController.signal,
                  thinkingConfig: {
                    includeThoughts: true,
                    thinkingLevel,
                  },
                  ...(webSearchEnabled ? { tools: [{ googleSearch: {} }] } : {}),
                },
              });

          const iterator = stream[Symbol.asyncIterator]();
          activeIterator = iterator;
          let finishReason: string | undefined;

          while (true) {
            if (clientDisconnected || geminiController.signal.aborted || emitter.isClosed()) {
              break;
            }
            const nextResult = await iterator.next();
            if (nextResult.done) break;
            if (clientDisconnected || geminiController.signal.aborted || emitter.isClosed()) {
              break;
            }
            const chunk = nextResult.value;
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
              if (addedQueries && !emitter.isClosed()) {
                finishPrepareIfNeeded();
                startedResearch = true;
                const allQueries = Array.from(seenQueries);
                emitter.send({ searchQueries: allQueries });
                writeActivity({
                  id: 'step-research',
                  kind: 'research',
                  label: `Searching · ${allQueries.length} ${allQueries.length === 1 ? 'query' : 'queries'}`,
                  queries: allQueries,
                  detail:
                    refByUrl.size > 0
                      ? `Returned ${refByUrl.size} ${refByUrl.size === 1 ? 'source' : 'sources'}`
                      : undefined,
                  status: startedWriting ? 'done' : 'running',
                });
              }
              if (addedRefs && !emitter.isClosed()) {
                finishPrepareIfNeeded();
                startedResearch = true;
                const allRefs = Array.from(refByUrl.values());
                emitter.send({ references: allRefs });
                writeActivity({
                  id: 'step-research',
                  kind: 'research',
                  label:
                    seenQueries.size > 0
                      ? `Searching · ${seenQueries.size} ${seenQueries.size === 1 ? 'query' : 'queries'}`
                      : `Found ${allRefs.length} ${allRefs.length === 1 ? 'source' : 'sources'}`,
                  queries: seenQueries.size > 0 ? Array.from(seenQueries) : undefined,
                  detail: `Returned ${allRefs.length} ${allRefs.length === 1 ? 'source' : 'sources'}`,
                  status: startedWriting ? 'done' : 'running',
                });
              }
            }

            const parts = candidate?.content?.parts;
            if (Array.isArray(parts) && parts.length > 0) {
              for (const part of parts) {
                if (!part?.text) continue;
                if (part.thought) {
                  finishPrepareIfNeeded();
                  if (thoughtStartMs === null) {
                    thoughtStartMs = Date.now();
                    writeActivity({
                      id: 'step-think',
                      kind: 'think',
                      label: 'Thinking',
                      status: 'running',
                    });
                  }
                  if (!emitter.isClosed()) {
                    emitter.send({ thoughtDelta: part.text });
                  }
                } else {
                  emitGeminiThinkingDone();
                  markGeminiWritingStarted();
                  if (!emitter.isClosed()) {
                    emitter.send({ delta: part.text });
                  }
                }
              }
            } else if (typeof chunk.text === 'string' && chunk.text.length > 0) {
              emitGeminiThinkingDone();
              markGeminiWritingStarted();
              if (!emitter.isClosed()) {
                emitter.send({ delta: chunk.text });
              }
            }
          }

          if (clientDisconnected || geminiController.signal.aborted || emitter.isClosed()) {
            emitter.end();
            return;
          }

          emitGeminiThinkingDone();
          const completeSuccess = isStreamCompleteSuccess(finishReason, false);
          const current = activeStepId();

          if (completeSuccess) {
            finishPrepareIfNeeded();
            if (startedWriting) {
              writeActivity({
                id: 'step-write',
                kind: 'write',
                label: 'Writing answer',
                status: 'done',
              });
            } else if (startedResearch) {
              writeActivity({
                id: 'step-research',
                kind: 'research',
                label: current.label,
                queries: seenQueries.size > 0 ? Array.from(seenQueries) : undefined,
                status: 'done',
              });
            }
            emitter.send({ done: true });
            emitter.end();
          } else {
            // Never mark active step as done when stream ended without valid STOP completion
            writeActivity({
              id: current.id,
              kind: current.kind,
              label: current.label,
              queries: current.id === 'step-research' && seenQueries.size > 0 ? Array.from(seenQueries) : undefined,
              status: 'interrupted',
            });
            emitter.send(chatTerminalFrame(finishReason, false));
            emitter.end();
          }
        } catch (err) {
          if (clientDisconnected || geminiController.signal.aborted) {
            emitter.end();
            return;
          }
          const formatted = formatApiError(err);
          const current = activeStepId();
          writeActivity({
            id: current.id,
            kind: current.kind,
            label: current.label,
            status: 'failed',
          });
          if (!emitter.isClosed()) {
            emitter.send({ error: formatted.message });
            emitter.end();
          }
        } finally {
          unsubscribeAbort();
        }
      },
    };
  }

  // Luna branch
  let apiKey: string;
  try {
    apiKey = getLlmApiKey(options);
  } catch (err) {
    const formatted = formatApiError(err);
    return { ok: false, status: formatted.status, error: formatted.message };
  }
  const baseUrl = getLlmBaseUrl(options);

  return {
    ok: true,
    runStream: async (emitter: ChatStreamEmitter) => {
      const writeActivity = (activity: ActivityPayload) => {
        if (!emitter.isClosed()) {
          emitter.send({ activity });
        }
      };

      const refByUrl = new Map<string, ReferenceItem>();
      const addSafeReference = (
        rawUrl?: string,
        rawTitle?: string,
        snippet?: string
      ): boolean => {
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

      const upstreamController = new AbortController();
      let clientDisconnected = false;
      let upstreamReader: ReadableStreamDefaultReader<Uint8Array> | null = null;

      const unsubscribeAbort = emitter.onAbort(() => {
        clientDisconnected = true;
        upstreamController.abort();
        if (upstreamReader) {
          void upstreamReader.cancel().catch(() => {});
        }
      });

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
        id: 'step-prepare',
        kind: 'analyze',
        label: 'Preparing answer',
        status: 'running',
      });

      let prepareFinished = false;
      let thoughtStartMs: number | null = null;
      let thoughtFinishedSent = false;
      let startedResearch = false;
      let startedWriting = false;
      const splitter = new ThinkTagSplitter();

      const finishPrepareIfNeeded = () => {
        if (prepareFinished) return;
        prepareFinished = true;
        writeActivity({
          id: 'step-prepare',
          kind: 'analyze',
          label: 'Preparing answer',
          status: 'done',
        });
      };

      const ensureThinkingStarted = () => {
        finishPrepareIfNeeded();
        if (thoughtStartMs === null) {
          thoughtStartMs = Date.now();
          writeActivity({
            id: 'step-think',
            kind: 'think',
            label: 'Thinking',
            status: 'running',
          });
        }
      };

      const emitThinkingDoneIfNeeded = () => {
        if (thoughtStartMs !== null && !thoughtFinishedSent && !emitter.isClosed()) {
          thoughtFinishedSent = true;
          writeActivity({
            id: 'step-think',
            kind: 'think',
            label: 'Thinking',
            status: 'done',
          });
          emitter.send({ thinkingDurationMs: Math.max(300, Date.now() - thoughtStartMs) });
        }
      };

      const markLunaWritingStarted = () => {
        if (startedWriting) return;
        finishPrepareIfNeeded();
        startedWriting = true;
        if (startedResearch) {
          writeActivity({
            id: 'step-research',
            kind: 'research',
            label: `Found ${refByUrl.size} ${refByUrl.size === 1 ? 'source' : 'sources'}`,
            status: 'done',
          });
        }
        writeActivity({
          id: 'step-write',
          kind: 'write',
          label: 'Writing answer',
          status: 'running',
        });
      };

      const activeStepId = (): { id: string; kind: ActivityPayload['kind']; label: string } => {
        if (startedWriting) {
          return { id: 'step-write', kind: 'write', label: 'Writing answer' };
        }
        if (startedResearch) {
          return {
            id: 'step-research',
            kind: 'research',
            label: `Found ${refByUrl.size} ${refByUrl.size === 1 ? 'source' : 'sources'}`,
          };
        }
        if (thoughtStartMs !== null && !thoughtFinishedSent) {
          return { id: 'step-think', kind: 'think', label: 'Thinking' };
        }
        return { id: 'step-prepare', kind: 'analyze', label: 'Preparing answer' };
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
          if (reasoning && !emitter.isClosed()) {
            ensureThinkingStarted();
            emitter.send({ thoughtDelta: reasoning });
            emitThinkingDoneIfNeeded();
          }
          if (msg?.content && !emitter.isClosed()) {
            const split = splitter.push(msg.content);
            const tail = splitter.flush();
            const fullThought = split.thought + tail.thought;
            const fullAnswer = split.answer + tail.answer;
            if (fullThought) {
              ensureThinkingStarted();
              emitter.send({ thoughtDelta: fullThought });
              emitThinkingDoneIfNeeded();
            }
            if (fullAnswer) {
              markLunaWritingStarted();
              emitter.send({ delta: fullAnswer });
            }
          }
          if (Array.isArray(payload?.citations)) {
            let added = false;
            for (const url of payload.citations) {
              if (addSafeReference(url)) added = true;
            }
            if (added && !emitter.isClosed()) {
              finishPrepareIfNeeded();
              startedResearch = true;
              const refs = Array.from(refByUrl.values());
              writeActivity({
                id: 'step-research',
                kind: 'research',
                label: `Found ${refs.length} ${refs.length === 1 ? 'source' : 'sources'}`,
                status: 'done',
              });
              emitter.send({ references: refs });
            }
          }

          if (!emitter.isClosed()) {
            const effectiveFinish = msg ? choice?.finish_reason : undefined;
            const completeSuccess = isStreamCompleteSuccess(effectiveFinish, false);
            const current = activeStepId();

            if (completeSuccess) {
              finishPrepareIfNeeded();
              if (startedWriting) {
                writeActivity({
                  id: 'step-write',
                  kind: 'write',
                  label: 'Writing answer',
                  status: 'done',
                });
              }
              emitter.send({ done: true });
            } else {
              writeActivity({
                id: current.id,
                kind: current.kind,
                label: current.label,
                status: 'interrupted',
              });
              emitter.send(chatTerminalFrame(effectiveFinish, false));
            }
            emitter.end();
          }
          return;
        }

        if (!upstream.body) {
          throw new Error('Upstream response stream was empty.');
        }

        const reader = upstream.body.getReader();
        upstreamReader = reader;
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
              ensureThinkingStarted();
              emitter.send({ thoughtDelta: reasoningChunk });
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
                ensureThinkingStarted();
                emitter.send({ thoughtDelta: thought });
              }
              if (answer) {
                emitThinkingDoneIfNeeded();
                markLunaWritingStarted();
                emitter.send({ delta: answer });
              }
            }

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
              finishPrepareIfNeeded();
              startedResearch = true;
              const refs = Array.from(refByUrl.values());
              writeActivity({
                id: 'step-research',
                kind: 'research',
                label: `Found ${refs.length} ${refs.length === 1 ? 'source' : 'sources'}`,
                status: startedWriting ? 'done' : 'running',
              });
              emitter.send({ references: refs });
            }
          } catch (parseErr) {
            if (parseErr instanceof SyntaxError) {
              return;
            }
            throw parseErr;
          }
        };

        while (true) {
          if (clientDisconnected || upstreamController.signal.aborted || emitter.isClosed()) {
            break;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (clientDisconnected || upstreamController.signal.aborted || emitter.isClosed()) {
            break;
          }

          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split(/\r?\n/);
          sseBuffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            processSseLine(rawLine);
          }
        }

        sseBuffer += decoder.decode();
        if (sseBuffer.includes('\n') && !emitter.isClosed() && !clientDisconnected) {
          const lines = sseBuffer.split(/\r?\n/);
          sseBuffer = lines.pop() ?? '';
          for (const rawLine of lines) {
            processSseLine(rawLine);
          }
        }

        if (clientDisconnected || upstreamController.signal.aborted || emitter.isClosed()) {
          emitter.end();
          return;
        }

        const tail = splitter.flush();
        if (tail.thought && !emitter.isClosed()) {
          ensureThinkingStarted();
          emitter.send({ thoughtDelta: tail.thought });
        }
        if (tail.answer && !emitter.isClosed()) {
          emitThinkingDoneIfNeeded();
          markLunaWritingStarted();
          emitter.send({ delta: tail.answer });
        }

        emitThinkingDoneIfNeeded();
        const completeSuccess = isStreamCompleteSuccess(finishReason, sawDoneMarker);
        const current = activeStepId();

        if (completeSuccess) {
          finishPrepareIfNeeded();
          if (startedWriting) {
            writeActivity({
              id: 'step-write',
              kind: 'write',
              label: 'Writing answer',
              status: 'done',
            });
          } else if (startedResearch) {
            writeActivity({
              id: 'step-research',
              kind: 'research',
              label: `Found ${refByUrl.size} ${refByUrl.size === 1 ? 'source' : 'sources'}`,
              status: 'done',
            });
          }
          emitter.send({ done: true });
          emitter.end();
        } else {
          writeActivity({
            id: current.id,
            kind: current.kind,
            label: current.label,
            status: 'interrupted',
          });
          emitter.send(chatTerminalFrame(finishReason, sawDoneMarker));
          emitter.end();
        }
      } catch (err) {
        if (clientDisconnected || upstreamController.signal.aborted) {
          emitter.end();
          return;
        }
        const formatted = formatApiError(err);
        const current = activeStepId();
        writeActivity({
          id: current.id,
          kind: current.kind,
          label: current.label,
          status: 'failed',
        });
        if (!emitter.isClosed()) {
          emitter.send({ error: formatted.message });
          emitter.end();
        }
      } finally {
        unsubscribeAbort();
      }
    },
  };
}

export async function handleChatTitle(
  rawBody: unknown,
  options?: CreateAppOptions
): Promise<JsonResult> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const { messages, model } = body;
  const selectedModel = normalizeSelectedModel(model);

  if (!Array.isArray(messages) || messages.length === 0) {
    return {
      status: 400,
      json: { error: 'Messages are required to generate a conversation title.' },
    };
  }

  const typedMessages = messages as Array<{ role?: string; content?: string }>;
  const snippet = typedMessages
    .filter((m) => typeof m?.content === 'string' && m.content.trim().length > 0)
    .slice(-6)
    .map(
      (m) =>
        `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${String(m.content).trim().slice(0, 500)}`
    )
    .join('\n');

  if (!snippet) {
    return { status: 200, json: { title: 'New Conversation' } };
  }

  const fallbackSource =
    typedMessages.find((m) => m?.role === 'user' && typeof m.content === 'string' && m.content.trim())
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
    return { status: 200, json: { title } };
  } catch {
    return { status: 200, json: { title: fallbackTitle } };
  }
}

export async function handleDocumentTool(
  rawBody: unknown,
  options?: CreateAppOptions
): Promise<JsonResult> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const { model, prompt, existingContent, refinementInstruction, conversationContext, attachments } =
    body;
  const selectedModel = normalizeSelectedModel(model);
  const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';
  const contextBlock =
    typeof conversationContext === 'string' && conversationContext.trim().length > 0
      ? `\n\nRecent conversation context:\n${conversationContext.trim().slice(0, 5000)}`
      : '';

  if (!promptText && !refinementInstruction) {
    return {
      status: 400,
      json: { error: 'Please describe the document you want to draft or refine.' },
    };
  }

  try {
    const userContent = buildOpenAiContent({
      role: 'user',
      content: existingContent
        ? `Refine the following document according to this instruction:\n${String(refinementInstruction || promptText).slice(0, 4000)}\n\nExisting document:\n${String(existingContent).slice(0, 24000)}`
        : `Write a complete, polished, publication-ready document for the following request:\n${promptText}${contextBlock}`,
      attachments: Array.isArray(attachments) ? (attachments as IncomingMessage['attachments']) : [],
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

    return {
      status: 200,
      json: {
        title: String(parsed.title || 'Untitled Document').slice(0, 160),
        subtitle: String(parsed.subtitle || '').slice(0, 220),
        category: String(parsed.category || 'Document').slice(0, 40),
        summary: String(parsed.summary || 'Your document is ready in Doc Studio.'),
        content: String(parsed.content || ''),
      },
    };
  } catch (err) {
    const formatted = formatApiError(err);
    return { status: formatted.status, json: { error: formatted.message } };
  }
}

export async function handleSlidesTool(
  rawBody: unknown,
  options?: CreateAppOptions
): Promise<JsonResult> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const {
    model,
    prompt,
    slideCount,
    theme,
    attachments,
    existingSlides,
    refinementInstruction,
    conversationContext,
  } = body;
  const selectedModel = normalizeSelectedModel(model);
  const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';
  const targetSlides = Math.min(10, Math.max(4, Number(slideCount) || 6));
  const contextBlock =
    typeof conversationContext === 'string' && conversationContext.trim().length > 0
      ? `\n\nRecent conversation context:\n${conversationContext.trim().slice(0, 5000)}`
      : '';

  if (!promptText && !refinementInstruction) {
    return { status: 400, json: { error: 'Please describe the presentation topic.' } };
  }

  try {
    const requestBody =
      existingSlides && refinementInstruction
        ? `Revise the following presentation deck to address every review comment cleanly while keeping strong visual variety:\n\nReview comments:\n${String(refinementInstruction).slice(0, 4000)}\n\nCurrent slides JSON:\n${JSON.stringify(existingSlides).slice(0, 24000)}`
        : `Design a crisp, executive-ready ${targetSlides}-slide presentation deck about:\n${promptText}${contextBlock}`;

    const userContent = buildOpenAiContent({
      role: 'user',
      content: requestBody,
      attachments: Array.isArray(attachments) ? (attachments as IncomingMessage['attachments']) : [],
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
    const chosenTheme =
      typeof theme === 'string' && validThemes.has(theme)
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

    return {
      status: 200,
      json: {
        title: String(parsed.title || 'Presentation Deck').slice(0, 140),
        subtitle: String(parsed.subtitle || '').slice(0, 200),
        summary: String(parsed.summary || 'Your PPT deck is ready in Slides Studio.'),
        theme: chosenTheme,
        slides,
      },
    };
  } catch (err) {
    const formatted = formatApiError(err);
    return { status: formatted.status, json: { error: formatted.message } };
  }
}

export async function handleVisualTool(
  rawBody: unknown,
  options?: CreateAppOptions
): Promise<JsonResult> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const { model, prompt, style, aspectRatio, existingSvg, refinementInstruction, conversationContext } =
    body;
  const selectedModel = normalizeSelectedModel(model);
  const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 4000) : '';
  const validRatios = new Set(['1:1', '16:9', '4:3']);
  const ratio = (
    typeof aspectRatio === 'string' && validRatios.has(aspectRatio) ? aspectRatio : '4:3'
  ) as '1:1' | '16:9' | '4:3';
  const chosenStyle =
    typeof style === 'string' && style.trim() ? style.trim().slice(0, 60) : 'Editorial Vector';
  const contextBlock =
    typeof conversationContext === 'string' && conversationContext.trim().length > 0
      ? `\n\nRecent conversation context:\n${conversationContext.trim().slice(0, 4000)}`
      : '';

  if (!promptText && !refinementInstruction) {
    return {
      status: 400,
      json: { error: 'Please describe the image, illustration, or diagram to create.' },
    };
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

    return {
      status: 200,
      json: {
        title: String(parsed.title || 'Generated Image').slice(0, 100),
        summary: String(parsed.summary || 'Your image is ready in Image Studio.'),
        style: chosenStyle,
        aspectRatio: ratio,
        palette,
        svgMarkup: safeSvg,
      },
    };
  } catch (err) {
    const formatted = formatApiError(err);
    return { status: formatted.status, json: { error: formatted.message } };
  }
}

export async function handleHtmlTool(
  rawBody: unknown,
  options?: CreateAppOptions
): Promise<JsonResult> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const { model, prompt, existingHtml, refinementInstruction, conversationContext, attachments } =
    body;
  const selectedModel = normalizeSelectedModel(model);
  const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';
  const contextBlock =
    typeof conversationContext === 'string' && conversationContext.trim().length > 0
      ? `\n\nRecent conversation context (use this to understand what prototype the user wants):\n${conversationContext.trim().slice(0, 5000)}`
      : '';

  if (!promptText && !refinementInstruction) {
    return {
      status: 400,
      json: { error: 'Please describe the HTML page or prototype you want to build.' },
    };
  }

  try {
    const requestBody =
      existingHtml && refinementInstruction
        ? `Revise the following single-file HTML page to address every review comment cleanly:\n\nReview comments:\n${String(refinementInstruction).slice(0, 4000)}\n\nExisting HTML:\n${String(existingHtml).slice(0, 30000)}`
        : `Build a polished, responsive, self-contained single-file HTML5 document (with inline <style> and optional vanilla <script> interactivity) for:\n${promptText}${contextBlock}`;

    const userContent = buildOpenAiContent({
      role: 'user',
      content: requestBody,
      attachments: Array.isArray(attachments) ? (attachments as IncomingMessage['attachments']) : [],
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
    return { status: 200, json: extracted };
  } catch (err) {
    const formatted = formatApiError(err);
    return { status: formatted.status, json: { error: formatted.message } };
  }
}
