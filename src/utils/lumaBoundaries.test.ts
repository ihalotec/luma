import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp, extractHtmlToolPayload } from '../../server';
import { generateHtmlTool, streamChatCompletion, StreamInterruptedError } from '../services/api';
import type { Attachment, ChatMessage, CitationSupport, SearchReference } from '../types/chat';
import {
  buildConversationContextSummary,
  collectUnambiguousClaimSupports,
  completeRunningActivitySteps,
  excludeSkippedPdfs,
  finalizeActivitySteps,
  resolveClaimCitationInsertions,
  resolveReferencesForSupport,
  sanitizeConversationTitle,
  shouldAutoRenameThread,
  upsertActivityStep,
  validateFileForAttachment,
} from './chatLogic';

test('attachment validation rejects PDF and accepts plain text', () => {
  assert.match(validateFileForAttachment({ name: 'fixture.PDF', type: '', size: 120 }, 0).error ?? '', /PDF/);
  assert.match(validateFileForAttachment({ name: 'fixture.txt', type: 'application/pdf', size: 120 }, 0).error ?? '', /PDF/);
  assert.equal(validateFileForAttachment({ name: 'fixture.txt', type: 'text/plain', size: 120 }, 0).valid, true);
});

test('skipping a legacy PDF changes the outgoing copy, not the saved chat', () => {
  const pdf = { id: 'p', name: 'legacy.PDF', mimeType: '', kind: 'document', size: 1 } as Attachment;
  const text = { id: 't', name: 'keep.txt', mimeType: 'text/plain', kind: 'document', size: 1 } as Attachment;
  const messages: ChatMessage[] = [
    { id: 'first', role: 'user', content: 'hi', createdAt: 1, attachments: [pdf, text] },
    { id: 'second', role: 'user', content: 'hi again', createdAt: 2, attachments: [pdf] },
  ];
  const filtered = excludeSkippedPdfs(messages, new Set(['first']));
  assert.deepEqual(filtered[0].attachments, [text]);
  assert.deepEqual(messages[0].attachments, [pdf, text]);
  assert.deepEqual(filtered[1].attachments, [pdf]);
});

test('chat API rejects PDF before upstream and distinguishes complete or interrupted replies', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  const nativeFetch = globalThis.fetch;
  const previousKey = process.env.LLM_API_KEY;
  const previousUrl = process.env.LLM_BASE_URL;
  const previousAlias = process.env.OPENAI_API_KEY;
  t.after(() => {
    globalThis.fetch = nativeFetch;
    if (previousKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.LLM_BASE_URL;
    else process.env.LLM_BASE_URL = previousUrl;
    if (previousAlias === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousAlias;
    return new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  let calls = 0;
  let upstreamBody = '';
  let upstreamType = 'text/event-stream';
  const line = (data: unknown) => 'data: ' + JSON.stringify(data) + '\n\n';
  const readDeltas = (events: string) =>
    events
      .split('\n\n')
      .filter((frame) => frame.startsWith('data: '))
      .map((frame) => (JSON.parse(frame.slice(6)) as { delta?: string }).delta ?? '')
      .join('');
  const delta = line({ choices: [{ delta: { content: 'partial answer' } }] });
  function send(body: unknown) {
    return nativeFetch(origin + '/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  globalThis.fetch = (async (url: string | URL | Request) => {
    calls += 1;
    if (url === 'https://luma-fixture.invalid/v1/models') return Response.json({ data: [{ id: 'luna' }] });
    assert.equal(url, 'https://luma-fixture.invalid/v1/chat/completions');
    return new Response(upstreamBody, { headers: { 'Content-Type': upstreamType } });
  }) as unknown as typeof fetch;

  process.env.LLM_BASE_URL = 'https://luma-fixture.invalid/v1';
  delete process.env.LLM_API_KEY;
  delete process.env.OPENAI_API_KEY;

  const pdf = { name: 'fixture.pdf', mimeType: 'application/pdf', base64Data: 'JVBERi0=' };
  const rejected = await send({ messages: [{ role: 'user', content: 'summarize it', attachments: [pdf] }] });
  assert.equal(rejected.status, 415);
  assert.match((await rejected.json()).error, /TXT or Markdown/);
  const studio = await nativeFetch(origin + '/api/tools/document', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'summarize it', attachments: [pdf] }),
  });
  assert.equal(studio.status, 415);
  await studio.text();
  const plain = { messages: [{ role: 'user', content: 'hello' }] };
  const missing = await send(plain);
  assert.equal(missing.status, 503);
  assert.match((await missing.json()).error, /LLM_API_KEY/);
  assert.equal(calls, 0);

  process.env.LLM_API_KEY = 'test-key';
  upstreamBody = delta;
  let body = await (await send(plain)).text();
  assert.equal(readDeltas(body), 'partial answer');
  assert.match(body, /interrupted before completion/);
  assert.doesNotMatch(body, /"done":true/);

  upstreamBody = delta + 'data: [DONE]\n\n';
  body = await (await send(plain)).text();
  assert.match(body, /"done":true/);
  assert.doesNotMatch(body, /"error":/);

  upstreamBody = delta + line({ choices: [{ delta: {}, finish_reason: 'stop' }] });
  assert.match(await (await send(plain)).text(), /"done":true/);

  upstreamBody = delta + line({ choices: [{ delta: {}, finish_reason: 'length' }] }) + 'data: [DONE]\n\n';
  body = await (await send(plain)).text();
  assert.match(body, /"error":/);
  assert.doesNotMatch(body, /"done":true/);

  upstreamType = 'application/json';
  upstreamBody = JSON.stringify({ choices: [{ message: { content: 'JSON fallback' }, finish_reason: 'stop' }] });
  body = await (await send(plain)).text();
  assert.equal(readDeltas(body), 'JSON fallback');
  assert.match(body, /"done":true/);

  for (const finish_reason of ['length', 'content_filter', null, undefined]) {
    upstreamBody = JSON.stringify({ choices: [{ message: { content: 'Partial JSON answer' }, finish_reason }] });
    body = await (await send(plain)).text();
    assert.equal(readDeltas(body), 'Partial JSON answer');
    assert.match(body, /interrupted before completion/);
    assert.doesNotMatch(body, /"done":true/);
  }

  upstreamBody = JSON.stringify({ error: { message: 'fixture did not complete' } });
  body = await (await send(plain)).text();
  assert.doesNotMatch(body, /"done":true/);
  assert.match(body, /"error":/);
});

test('browser client preserves partial text and rejects EOF without a complete terminal event', async (t) => {
  const previousFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = previousFetch;
  });
  let payload = 'data: {"delta":"partial"}\n\n';
  globalThis.fetch = (async () => new Response(payload)) as unknown as typeof fetch;
  const seen: string[] = [];
  const args: Parameters<typeof streamChatCompletion>[0] = {
    messages: [{ role: 'user', content: 'hello' } as ChatMessage],
    reasoningMode: 'fast',
    responseTone: 'balanced',
    customInstructions: '',
    onDelta: (chunk) => seen.push(chunk),
  };
  await assert.rejects(() => streamChatCompletion(args), /interrupted before completion/);
  assert.deepEqual(seen, ['partial']);

  payload += 'data: {"done":true}\n\n';
  assert.equal(await streamChatCompletion(args), 'partial');
});

test('chat API routes model=gemini via GEMINI_API_KEY, rejects PDF, and enforces STOP completion', async (t) => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  let geminiCalls = 0;
  let plannedChunks: Array<{
    candidates: Array<{
      finishReason?: string;
      content?: { parts: Array<{ text: string; thought?: boolean }> };
    }>;
  }> = [];

  const app = createApp({
    geminiStreamOverride: async function* ({ model }) {
      geminiCalls += 1;
      assert.equal(model, 'gemini-4-hydrogen');
      for (const chunk of plannedChunks) {
        yield chunk;
      }
    },
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    return new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;

  const readDeltas = (events: string) =>
    events
      .split('\n\n')
      .filter((frame) => frame.startsWith('data: '))
      .map((frame) => (JSON.parse(frame.slice(6)) as { delta?: string }).delta ?? '')
      .join('');

  const send = (body: unknown) =>
    fetch(origin + '/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  delete process.env.GEMINI_API_KEY;
  const healthBefore = (await (await fetch(origin + '/api/health')).json()) as {
    models: { luna: { id: string; configured: boolean }; gemini: { id: string; configured: boolean } };
  };
  assert.equal(healthBefore.models.gemini.id, 'gemini-4-hydrogen');
  assert.equal(healthBefore.models.gemini.configured, false);

  const missingKey = await send({ model: 'gemini', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(missingKey.status, 503);
  assert.match((await missingKey.json()).error, /GEMINI_API_KEY/);
  assert.equal(geminiCalls, 0);

  process.env.GEMINI_API_KEY = 'synthetic-gemini-key';
  const healthAfter = (await (await fetch(origin + '/api/health')).json()) as {
    models: { gemini: { configured: boolean } };
  };
  assert.equal(healthAfter.models.gemini.configured, true);

  const pdf = { name: 'fixture.pdf', mimeType: 'application/pdf', base64Data: 'JVBERi0=' };
  const pdfRejected = await send({
    model: 'gemini',
    messages: [{ role: 'user', content: 'read pdf', attachments: [pdf] }],
  });
  assert.equal(pdfRejected.status, 415);
  assert.match((await pdfRejected.json()).error, /TXT or Markdown/);
  assert.equal(geminiCalls, 0);

  plannedChunks = [
    { candidates: [{ content: { parts: [{ text: 'Hello from ' }] } }] },
    { candidates: [{ content: { parts: [{ text: 'Gemini!' }] }, finishReason: 'STOP' }] },
  ];
  const completeBody = await (
    await send({ model: 'gemini', messages: [{ role: 'user', content: 'say hi' }] })
  ).text();
  assert.equal(readDeltas(completeBody), 'Hello from Gemini!');
  assert.match(completeBody, /"done":true/);
  assert.doesNotMatch(completeBody, /"error":/);
  assert.equal(geminiCalls, 1);

  plannedChunks = [
    { candidates: [{ content: { parts: [{ text: 'Truncated' }] }, finishReason: 'MAX_TOKENS' }] },
  ];
  const maxTokensBody = await (
    await send({ model: 'gemini', messages: [{ role: 'user', content: 'long answer' }] })
  ).text();
  assert.equal(readDeltas(maxTokensBody), 'Truncated');
  assert.match(maxTokensBody, /interrupted before completion/);
  assert.doesNotMatch(maxTokensBody, /"done":true/);

  plannedChunks = [
    { candidates: [{ content: { parts: [{ text: 'Abrupt EOF' }] } }] },
  ];
  const eofBody = await (
    await send({ model: 'gemini', messages: [{ role: 'user', content: 'eof' }] })
  ).text();
  assert.equal(readDeltas(eofBody), 'Abrupt EOF');
  assert.match(eofBody, /interrupted before completion/);
  assert.doesNotMatch(eofBody, /"done":true/);
});

test('extractHtmlToolPayload accepts JSON, fenced HTML, and raw <!doctype html> without JSON.parse crashes', () => {
  const fromJson = extractHtmlToolPayload(
    JSON.stringify({
      title: 'Extraction Rule Builder',
      subtitle: 'Interactive modal prototype',
      summary: 'Built the rule builder prototype.',
      html: '<!doctype html><html><body><h1>Rule Builder</h1></body></html>',
    })
  );
  assert.equal(fromJson.title, 'Extraction Rule Builder');
  assert.match(fromJson.html, /<h1>Rule Builder<\/h1>/);

  const fromRawDoctype = extractHtmlToolPayload(
    '<!doctype html><html><head><title>Rule Builder Prototype</title></head><body><main>Hello</main></body></html>',
    'create prototype'
  );
  assert.equal(fromRawDoctype.title, 'Rule Builder Prototype');
  assert.match(fromRawDoctype.html, /<main>Hello<\/main>/);

  const fromFenced = extractHtmlToolPayload(
    'Sure, here is your prototype:\n```html\n<!doctype html><html><body><button>Test</button></body></html>\n```',
    'create prototype'
  );
  assert.equal(fromFenced.title, 'Create prototype');
  assert.match(fromFenced.html, /<button>Test<\/button>/);

  assert.throws(() => extractHtmlToolPayload('plain text without html or json'), /valid HTML or JSON/);
});

test('generateHtmlTool surfaces clear error when server returns an HTML gateway error page', async (t) => {
  const previousFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = previousFetch;
  });

  globalThis.fetch = (async () =>
    new Response('<!doctype html><html><body><h1>502 Bad Gateway</h1></body></html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    })) as unknown as typeof fetch;

  await assert.rejects(
    () => generateHtmlTool({ prompt: 'create prototype' }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /HTML error page \(HTTP 502\)/);
      assert.doesNotMatch(err.message, /Unexpected token '<'/);
      return true;
    }
  );
});

test('auto-rename, conversation context, and activity step helpers behave deterministically', () => {
  assert.equal(
    sanitizeConversationTitle('<think>reasoning</think>\n"Title: extraction rule prototype."'),
    'Extraction rule prototype'
  );
  assert.equal(sanitizeConversationTitle('   ', 'Fallback Title'), 'Fallback Title');

  assert.equal(
    shouldAutoRenameThread({
      title: 'Initial',
      titleLockedByUser: false,
      messages: [{ id: 'u1', role: 'user', content: 'Build rule builder', createdAt: 1 }],
    }),
    true
  );
  assert.equal(
    shouldAutoRenameThread({
      title: 'Custom Manual Title',
      titleLockedByUser: true,
      messages: [{ id: 'u1', role: 'user', content: 'Build rule builder', createdAt: 1 }],
    }),
    false
  );

  const summary = buildConversationContextSummary([
    { id: 'u1', role: 'user', content: 'Design an extraction rule modal', createdAt: 1 },
    { id: 'a1', role: 'assistant', content: 'Here is the spec for the Extraction Rule Builder modal.', createdAt: 2 },
  ]);
  assert.match(summary, /User: Design an extraction rule modal/);
  assert.match(summary, /Extraction Rule Builder modal/);

  let steps = upsertActivityStep(undefined, {
    id: 'step-research',
    kind: 'research',
    label: 'Searching web',
    queries: ['extraction rule ui'],
    status: 'running',
  });
  steps = upsertActivityStep(steps, {
    id: 'step-research',
    kind: 'research',
    label: 'Searched 2 web queries',
    queries: ['extraction rule ui', 'mobile capture ux'],
    status: 'done',
  });
  assert.equal(steps.length, 1);
  assert.deepEqual(steps[0].queries, ['extraction rule ui', 'mobile capture ux']);
  assert.equal(steps[0].status, 'done');

  const finished = completeRunningActivitySteps([
    { id: 's1', kind: 'think', label: 'Thinking', status: 'running' },
  ]);
  assert.equal(finished?.[0].status, 'done');
});

test('POST /api/chat/title generates sanitized titles and Gemini stream redacts private thoughts while emitting safe activity, sources, and claim supports', async (t) => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  const app = createApp({
    geminiApiKey: 'synthetic-gemini-key',
    geminiStreamOverride: async function* () {
      yield {
        candidates: [
          {
            groundingMetadata: {
              webSearchQueries: ['extraction rule ui patterns'],
              groundingChunks: [
                { web: { uri: 'https://example.com/rules', title: 'Extraction Rule Patterns' } },
              ],
            },
            content: {
              parts: [{ text: 'Comparing rule builder interaction patterns.', thought: true }],
            },
          },
        ],
      };
      yield {
        candidates: [
          {
            content: { parts: [{ text: 'Use inline condition chips with preview.' }] },
            groundingMetadata: {
              groundingSupports: [
                {
                  segment: { text: 'Use inline condition chips with preview.' },
                  groundingChunkIndices: [0],
                },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      };
    },
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    return new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;

  // Check Gemini stream emits Perplexity-style activity, searchQueries, references, citationSupports — NEVER raw thoughtDelta
  const streamRes = await fetch(origin + '/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gemini',
      useWebSearch: true,
      messages: [{ role: 'user', content: 'Design an extraction rule modal' }],
    }),
  });
  const body = await streamRes.text();
  assert.match(body, /"activity":\{/);
  assert.match(body, /"step-think"/);
  assert.match(body, /"thinkingDurationMs":/);
  assert.match(body, /"searchQueries":\["extraction rule ui patterns"\]/);
  assert.match(body, /"references":\[.*"https:\/\/example\.com\/rules"/);
  assert.match(body, /"citationSupports":\[.*"Use inline condition chips with preview\."/);
  assert.doesNotMatch(body, /"thoughtDelta":/);
  assert.doesNotMatch(body, /Comparing rule builder interaction patterns\./);
  assert.match(body, /"delta":"Use inline condition chips with preview\."/);
  assert.match(body, /"done":true/);

  // Check /api/chat/title safely returns a sanitized title (falling back gracefully when no live upstream is reachable)
  const titleRes = await fetch(origin + '/api/chat/title', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'luna',
      messages: [
        { role: 'user', content: 'extraction rule builder prototype' },
        { role: 'assistant', content: 'I built an interactive extraction rule builder modal.' },
      ],
    }),
  });
  assert.equal(titleRes.status, 200);
  const titleJson = (await titleRes.json()) as { title?: string };
  assert.ok(titleJson.title && titleJson.title.length > 0);
});

test('finalizeActivitySteps and shouldAutoRenameThread enforce stream states and auto-title guards', () => {
  const mixed = finalizeActivitySteps(
    [
      { id: 'step-analyze', kind: 'analyze', label: 'Understanding your request', status: 'done' },
      { id: 'step-write', kind: 'write', label: 'Writing answer', status: 'running' },
    ],
    'stopped'
  );
  assert.equal(mixed?.[0].status, 'done');
  assert.equal(mixed?.[1].status, 'stopped');

  const interrupted = finalizeActivitySteps(
    [{ id: 'step-write', kind: 'write', label: 'Writing answer', status: 'running' }],
    'interrupted'
  );
  assert.equal(interrupted?.[0].status, 'interrupted');

  const failed = finalizeActivitySteps(
    [{ id: 'step-prepare', kind: 'analyze', label: 'Preparing answer', status: 'running' }],
    'failed'
  );
  assert.equal(failed?.[0].status, 'failed');

  assert.equal(
    shouldAutoRenameThread(
      {
        title: 'Initial',
        titleLockedByUser: false,
        titleAutoGenerated: false,
        messages: [{ id: 'u1', role: 'user', content: 'Explain CRDTs', createdAt: 1 }],
      },
      false
    ),
    false
  );
  assert.equal(
    shouldAutoRenameThread(
      {
        title: 'Already Named',
        titleLockedByUser: false,
        titleAutoGenerated: true,
        messages: [{ id: 'u1', role: 'user', content: 'Explain CRDTs', createdAt: 1 }],
      },
      true
    ),
    false
  );
});

test('browser client rejects truncated terminal SSE frame without trailing double-newline', async (t) => {
  const previousFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = previousFetch;
  });

  globalThis.fetch = (async () =>
    new Response('data: {"delta":"partial answer"}\n\ndata: {"done":true}')) as unknown as typeof fetch;

  const seen: string[] = [];
  await assert.rejects(
    () =>
      streamChatCompletion({
        messages: [{ role: 'user', content: 'hello' } as ChatMessage],
        reasoningMode: 'fast',
        responseTone: 'balanced',
        customInstructions: '',
        onDelta: (chunk) => seen.push(chunk),
      }),
    (err: unknown) => err instanceof StreamInterruptedError
  );
  assert.deepEqual(seen, ['partial answer']);
});

test('interrupted streams mark active step interrupted (not done), never fabricate search steps, propagate aborts, and return 404 on unknown /api/*', async (t) => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'synthetic-gemini-key';

  let geminiAborted = false;
  let geminiIteratorClosed = false;
  let releaseSecondChunk: (() => void) | null = null;
  let mode: 'no-search-interrupt' | 'abort-wait' = 'no-search-interrupt';

  const app = createApp({
    geminiApiKey: 'synthetic-gemini-key',
    geminiStreamOverride: ({ abortSignal }) => {
      abortSignal?.addEventListener('abort', () => {
        geminiAborted = true;
      });
      const asyncGen = (async function* () {
        try {
          yield {
            candidates: [{ content: { parts: [{ text: 'First chunk without search. ' }] } }],
          };
          if (mode === 'abort-wait') {
            await new Promise<void>((resolve) => {
              releaseSecondChunk = resolve;
              abortSignal?.addEventListener('abort', () => resolve(), { once: true });
            });
          }
        } finally {
          geminiIteratorClosed = true;
        }
      })();
      return asyncGen;
    },
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    releaseSecondChunk?.();
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    return new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;

  // Unknown /api/* returns 404 JSON, never HTML
  const unknownApi = await fetch(origin + '/api/does-not-exist');
  assert.equal(unknownApi.status, 404);
  const unknownJson = (await unknownApi.json()) as { error?: string };
  assert.match(unknownJson.error ?? '', /not found/i);

  // Interrupted Gemini stream without search: must not emit 'research' activity and must mark active step interrupted
  const interruptRes = await fetch(origin + '/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gemini',
      useWebSearch: true,
      messages: [{ role: 'user', content: 'Quick answer please' }],
    }),
  });
  const interruptBody = await interruptRes.text();
  const events = interruptBody
    .split('\n\n')
    .filter((f) => f.startsWith('data: '))
    .map((f) => JSON.parse(f.slice(6)) as { activity?: { id: string; kind: string; status: string }; error?: string; done?: boolean });

  assert.equal(
    events.some((e) => e.activity?.kind === 'research'),
    false,
    'Must not fabricate research activity when provider sent no search events'
  );
  const writeEvents = events.filter((e) => e.activity?.id === 'step-write');
  assert.ok(writeEvents.length >= 2);
  assert.equal(writeEvents[writeEvents.length - 1].activity?.status, 'interrupted');
  assert.equal(events.some((e) => e.done === true), false);
  assert.equal(events.some((e) => Boolean(e.error)), true);

  // Client abort closes Gemini upstream stream & triggers abortSignal
  mode = 'abort-wait';
  const clientController = new AbortController();
  const abortRes = await fetch(origin + '/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: clientController.signal,
    body: JSON.stringify({
      model: 'gemini',
      messages: [{ role: 'user', content: 'Wait then abort' }],
    }),
  });
  const reader = abortRes.body!.getReader();
  await reader.read();
  clientController.abort();
  await reader.cancel().catch(() => {});
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(geminiAborted, true);
  assert.equal(geminiIteratorClosed, true);
});

test('claim citation matching maps verified claims across distinct, reordered, and merged sources while leaving unmapped [1] numbers plain', () => {
  const refA: SearchReference = {
    id: 'ref-1',
    index: 1,
    title: 'Source Alpha',
    url: 'https://alpha.example.com/doc',
    domain: 'alpha.example.com',
  };
  const refB: SearchReference = {
    id: 'ref-2',
    index: 2,
    title: 'Source Beta',
    url: 'https://beta.example.com/doc',
    domain: 'beta.example.com',
  };

  const supports: CitationSupport[] = [
    {
      id: 'sup-1',
      text: 'Alpha benchmark cuts startup latency.',
      sourceIds: ['ref-1'],
      sourceUrls: ['https://alpha.example.com/doc'],
    },
    {
      id: 'sup-2',
      text: 'Beta study doubles throughput.',
      sourceIds: ['ref-2'],
      sourceUrls: ['https://beta.example.com/doc'],
    },
  ];

  const prose =
    'Item [1] in this list is ordinary prose. Alpha benchmark cuts startup latency. Beta study doubles throughput.';

  // 1. Two claims with distinct sources -> resolves exact offsets & ignores literal [1]
  const insertions = resolveClaimCitationInsertions(prose, supports, [refA, refB]);
  assert.equal(insertions.length, 2);
  assert.equal(
    prose.slice(0, insertions[0].offset).endsWith('Alpha benchmark cuts startup latency.'),
    true
  );
  assert.deepEqual(
    insertions[0].references.map((r) => r.id),
    ['ref-1']
  );
  assert.equal(
    prose.slice(0, insertions[1].offset).endsWith('Beta study doubles throughput.'),
    true
  );
  assert.deepEqual(
    insertions[1].references.map((r) => r.id),
    ['ref-2']
  );

  // 2. Reordered sources (both array order AND display index flipped) -> claim still resolves to exact URL/ID
  const reorderedRefs: SearchReference[] = [
    { ...refB, index: 1 },
    { ...refA, index: 2 },
  ];
  const reorderedInsertions = resolveClaimCitationInsertions(prose, supports, reorderedRefs);
  assert.equal(reorderedInsertions.length, 2);
  assert.equal(reorderedInsertions[0].references[0].url, 'https://alpha.example.com/doc');
  assert.equal(reorderedInsertions[0].references[0].index, 2);
  assert.equal(reorderedInsertions[1].references[0].url, 'https://beta.example.com/doc');
  assert.equal(reorderedInsertions[1].references[0].index, 1);

  // 3. Fallback resolution by normalized URL when IDs differ after deduplication
  assert.deepEqual(
    resolveReferencesForSupport(
      {
        id: 'sup-url',
        text: 'Claim',
        sourceIds: ['old-merged-id'],
        sourceUrls: ['https://alpha.example.com/doc'],
      },
      reorderedRefs
    ).map((r) => r.url),
    ['https://alpha.example.com/doc']
  );

  // 4. Unmapped response (e.g. Luna citations list without groundingSupports) -> zero inline citation buttons
  assert.deepEqual(
    resolveClaimCitationInsertions('Plain answer [1] citing [2] manually.', undefined, [refA, refB]),
    []
  );
  assert.deepEqual(
    resolveClaimCitationInsertions('Plain answer [1] citing [2] manually.', [], [refA, refB]),
    []
  );
});

test('Gemini groundingSupports merges duplicate chunk URLs and slices UTF-8 byte offsets without text field', async (t) => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'synthetic-gemini-key';

  const answerText = 'Café speed improves. Beta keeps stability.';
  const seg1 = 'Café speed improves.';
  const seg2 = 'Beta keeps stability.';
  const utf8Bytes = Buffer.from(answerText, 'utf8');
  const start2 = utf8Bytes.indexOf(seg2);
  const end2 = start2 + Buffer.byteLength(seg2, 'utf8');

  const app = createApp({
    geminiApiKey: 'synthetic-gemini-key',
    geminiStreamOverride: async function* () {
      yield {
        candidates: [
          {
            groundingMetadata: {
              webSearchQueries: ['café latency'],
              groundingChunks: [
                { web: { uri: 'https://dup.example.com/guide', title: 'Guide Primary' } },
                { web: { uri: 'https://beta.example.com/report', title: 'Beta Report' } },
                { web: { uri: 'https://dup.example.com/guide', title: 'Guide Duplicate' } },
              ],
              groundingSupports: [
                {
                  segment: { text: seg1 },
                  groundingChunkIndices: [0, 2],
                },
                { segment: { text: 'SYNTHETIC_UNPUBLISHED_METADATA' }, groundingChunkIndices: [0] },
                { segment: { partIndex: 1, text: seg1 }, groundingChunkIndices: [0] },
                { segment: { partIndex: 42, text: seg1 }, groundingChunkIndices: [1] },
                { segment: { partIndex: 42, startIndex: start2, endIndex: end2 }, groundingChunkIndices: [0] },
                { segment: { startIndex: 1, endIndex: 3, text: seg1 }, groundingChunkIndices: [1] },
              ],
            },
          },
        ],
      };
      yield {
        candidates: [
          {
            content: {
              parts: [
                { text: answerText },
                { text: 'SYNTHETIC_THOUGHT_ONLY', thought: true },
              ],
            },
            groundingMetadata: {
              groundingSupports: [
                {
                  segment: { startIndex: start2, endIndex: end2, partIndex: 0 },
                  groundingChunkIndices: [1],
                },
                // A source-text match cannot convert the thought part into public provenance.
                { segment: { partIndex: 1, text: seg1 }, groundingChunkIndices: [1] },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      };
    },
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    return new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  const res = await fetch(`http://127.0.0.1:${address.port}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gemini', messages: [{ role: 'user', content: 'compare' }] }),
  });
  const body = await res.text();
  assert.doesNotMatch(body, /SYNTHETIC_(?:UNPUBLISHED_METADATA|THOUGHT_ONLY)/);
  const frames = body
    .split('\n\n')
    .filter((f) => f.startsWith('data: '))
    .map((f) => JSON.parse(f.slice(6)) as { references?: SearchReference[]; citationSupports?: CitationSupport[] });

  const finalRefs = [...frames].reverse().find((f) => Array.isArray(f.references))?.references ?? [];
  const finalSupports =
    [...frames].reverse().find((f) => Array.isArray(f.citationSupports))?.citationSupports ?? [];

  assert.equal(finalRefs.length, 2, 'Duplicate URL in groundingChunks must merge into 2 unique references');
  assert.equal(finalSupports.length, 2);
  assert.equal(finalSupports[0].text, seg1);
  assert.deepEqual(finalSupports[0].sourceIds, [finalRefs[0].id]);
  assert.equal(finalSupports[1].text, seg2);
  assert.deepEqual(finalSupports[1].sourceIds, [finalRefs[1].id]);
});

test('Luna SSE and JSON fallback redact split <think> tags and reasoning fields while preserving activity status and answer', async (t) => {
  const previousKey = process.env.LLM_API_KEY;
  const previousUrl = process.env.LLM_BASE_URL;
  const nativeFetch = globalThis.fetch;

  let mode: 'sse' | 'json' = 'sse';
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');

  t.after(() => {
    globalThis.fetch = nativeFetch;
    if (previousKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.LLM_BASE_URL;
    else process.env.LLM_BASE_URL = previousUrl;
    return new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;

  process.env.LLM_API_KEY = 'synthetic-luna-key';
  process.env.LLM_BASE_URL = 'https://luma-fixture.invalid/v1';

  globalThis.fetch = (async (url: string | URL | Request) => {
    if (url === 'https://luma-fixture.invalid/v1/models') {
      return Response.json({ data: [{ id: 'luna' }] });
    }
    if (mode === 'json') {
      return Response.json({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              reasoning_content: 'SECRET_JSON_REASONING',
              content: '<think>SECRET_JSON_THINK_TAG</think>Public JSON answer.',
            },
          },
        ],
      });
    }
    const streamBody =
      'data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: 'SECRET_DELTA_REASONING' } }] }) + '\n\n' +
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Before <thi' } }] }) + '\n\n' +
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'nk>SECRET_SPLIT_TAG' } }] }) + '\n\n' +
      'data: ' + JSON.stringify({ choices: [{ delta: { content: '</thi' } }] }) + '\n\n' +
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'nk> After.' } }] }) + '\n\n' +
      'data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n' +
      'data: [DONE]\n\n';
    return new Response(streamBody, { headers: { 'Content-Type': 'text/event-stream' } });
  }) as unknown as typeof fetch;

  const sseRes = await nativeFetch(`${origin}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'test' }] }),
  });
  const sseText = await sseRes.text();
  assert.doesNotMatch(sseText, /"thoughtDelta":/);
  assert.doesNotMatch(sseText, /SECRET_DELTA_REASONING|SECRET_SPLIT_TAG/);
  assert.doesNotMatch(sseText, /<think>|<\/think>/i);
  assert.match(sseText, /"step-think"/);
  assert.match(sseText, /"step-write"/);
  const sseAnswer = sseText
    .split('\n\n')
    .filter((f) => f.startsWith('data: '))
    .map((f) => (JSON.parse(f.slice(6)) as { delta?: string }).delta ?? '')
    .join('');
  assert.equal(sseAnswer, 'Before  After.');
  assert.match(sseText, /"done":true/);

  mode = 'json';
  const jsonRes = await nativeFetch(`${origin}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'test json' }] }),
  });
  const jsonText = await jsonRes.text();
  assert.doesNotMatch(jsonText, /"thoughtDelta":/);
  assert.doesNotMatch(jsonText, /SECRET_JSON_REASONING|SECRET_JSON_THINK_TAG/);
  assert.match(jsonText, /"delta":"Public JSON answer\."/);
  assert.match(jsonText, /"done":true/);
});

test('explicit upstream timeout aborts idle provider and surfaces clear error status', async (t) => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'synthetic-gemini-key';
  let abortFired = false;

  const app = createApp({
    geminiApiKey: 'synthetic-gemini-key',
    upstreamTimeoutMs: 120,
    geminiStreamOverride: ({ abortSignal }) => {
      abortSignal?.addEventListener('abort', () => {
        abortFired = true;
      });
      return (async function* () {
        yield* [];
        await new Promise<void>((resolve) => {
          abortSignal?.addEventListener('abort', () => resolve(), { once: true });
        });
      })();
    },
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    return new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  const res = await fetch(`http://127.0.0.1:${address.port}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gemini', messages: [{ role: 'user', content: 'hang' }] }),
  });
  const text = await res.text();
  assert.equal(abortFired, true);
  assert.match(text, /did not send data within/i);
  assert.match(text, /"status":"failed"/);
  assert.doesNotMatch(text, /"done":true/);
});

test('two Gemini events sharing parts[0] with delayed citation metadata fall back to Sources-only, while event-local offsets bind strictly', async (t) => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'synthetic-gemini-key';
  let scenario: 'delayed-metadata' | 'event-local' = 'delayed-metadata';

  const app = createApp({
    geminiApiKey: 'synthetic-gemini-key',
    geminiStreamOverride: async function* () {
      if (scenario === 'delayed-metadata') {
        yield {
          candidates: [{ content: { parts: [{ text: 'First parts-zero claim. ' }] } }],
        };
        yield {
          candidates: [{ content: { parts: [{ text: 'Second parts-zero claim.' }] } }],
        };
        yield {
          candidates: [
            {
              groundingMetadata: {
                webSearchQueries: ['two event parts zero'],
                groundingChunks: [
                  { web: { uri: 'https://source-a.example.com/1', title: 'Source One' } },
                  { web: { uri: 'https://source-b.example.com/2', title: 'Source Two' } },
                ],
                groundingSupports: [
                  {
                    segment: { partIndex: 0, startIndex: 0, endIndex: 23 },
                    groundingChunkIndices: [0],
                  },
                  {
                    segment: { startIndex: 0, endIndex: 24 },
                    groundingChunkIndices: [1],
                  },
                ],
              },
              finishReason: 'STOP',
            },
          ],
        };
        return;
      }

      // Event-local: Event 1 has parts[0], Event 2 also has parts[0] + its own groundingMetadata
      yield {
        candidates: [{ content: { parts: [{ text: 'Alpha prefix text. ' }] } }],
      };
      yield {
        candidates: [
          {
            content: { parts: [{ text: 'Beta local claim.' }] },
            groundingMetadata: {
              groundingChunks: [
                { web: { uri: 'https://local.example.com/beta', title: 'Beta Source' } },
                { web: { uri: 'https://overflow.example.com/out', title: 'Overflow Source' } },
              ],
              groundingSupports: [
                {
                  segment: { partIndex: 0, startIndex: 0, endIndex: 17 },
                  groundingChunkIndices: [0],
                },
                {
                  segment: { partIndex: 0, startIndex: 0, endIndex: 25 },
                  groundingChunkIndices: [1],
                },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      };
    },
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    return new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  // 1. Two parts[0] events + delayed metadata -> Sources populated, ZERO inline citationSupports
  const delayedRes = await fetch(`http://127.0.0.1:${address.port}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gemini', messages: [{ role: 'user', content: 'delayed' }] }),
  });
  const delayedFrames = (await delayedRes.text())
    .split('\n\n')
    .filter((f) => f.startsWith('data: '))
    .map((f) => JSON.parse(f.slice(6)) as { references?: SearchReference[]; citationSupports?: CitationSupport[] });

  const delayedRefs = [...delayedFrames].reverse().find((f) => Array.isArray(f.references))?.references ?? [];
  const delayedSupports =
    [...delayedFrames].reverse().find((f) => Array.isArray(f.citationSupports))?.citationSupports ?? [];
  assert.equal(delayedRefs.length, 2, 'Sources must still be shown when delayed supports are ambiguous');
  assert.equal(delayedSupports.length, 0, 'Ambiguous delayed supports across two parts[0] events must not produce inline citations');

  // 2. Two parts[0] events + metadata in Event 2 -> [0,17) binds strictly to Event 2 parts[0], out-of-local-bounds rejected
  scenario = 'event-local';
  const localRes = await fetch(`http://127.0.0.1:${address.port}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gemini', messages: [{ role: 'user', content: 'local' }] }),
  });
  const localFrames = (await localRes.text())
    .split('\n\n')
    .filter((f) => f.startsWith('data: '))
    .map((f) => JSON.parse(f.slice(6)) as { references?: SearchReference[]; citationSupports?: CitationSupport[] });

  const localRefs = [...localFrames].reverse().find((f) => Array.isArray(f.references))?.references ?? [];
  const localSupports =
    [...localFrames].reverse().find((f) => Array.isArray(f.citationSupports))?.citationSupports ?? [];
  assert.equal(localRefs.length, 2);
  assert.equal(localSupports.length, 1);
  assert.equal(localSupports[0].text, 'Beta local claim.');
  assert.deepEqual(localSupports[0].sourceIds, [localRefs[0].id]);
});

test('citation supports require one whole visible claim in the answer', () => {
  const support = { id: 'support-1', text: 'Reusable claim.', sourceIds: ['ref-1'] };
  const index = (...texts: string[]) =>
    collectUnambiguousClaimSupports(
      texts.map((text, block) => ({ block, text })),
      [support]
    );
  assert.deepEqual([...index('Unrelated.', 'Reusable claim.')], [[1, [support]]]);
  assert.equal(index('Reusable claim.', 'Reusable claim.').size, 0);
  assert.equal(index('Reusable claim. Reusable\nclaim.').size, 0);
  assert.equal(index('NonReusable claim.').size, 0);
});


test('Gemini streamed source slots append across events and never infer an unrelated delayed part', async (t) => {
  const alpha = 'Café source alpha.';
  const beta = 'Source beta has its own claim.';
  const uniqueOrdinal = 'Unrelated public text at parts[1].';
  const metadataOnly = 'A public cue appears once.';
  const repeated = 'Repeat this cue.';
  const sourceA = { web: { uri: 'https://alpha.example.com/a', title: 'Source A' } };
  const sourceB = { web: { uri: 'https://beta.example.com/b', title: 'Source B' } };

  const app = createApp({
    geminiApiKey: 'synthetic-gemini-key',
    geminiStreamOverride: async function* () {
      yield { candidates: [{
        content: { parts: [{ text: alpha + ' ' }, { text: uniqueOrdinal + ' ' }] },
        groundingMetadata: {
          groundingChunks: [sourceA, {}, { web: { uri: 'not-a-url' } }],
          groundingSupports: [
            { segment: { partIndex: 0, endIndex: Buffer.byteLength(alpha) }, groundingChunkIndices: [0] },
          ],
        },
      }] };
      yield { candidates: [{
        content: { parts: [{ text: beta + ' ' + metadataOnly + ' ' + repeated + ' ' + repeated }] },
        groundingMetadata: {
          groundingChunks: [sourceB, sourceA],
          groundingSupports: [
            { segment: { partIndex: 0, endIndex: Buffer.byteLength(beta) }, groundingChunkIndices: [3] },
            { segment: { text: alpha }, groundingChunkIndices: [0, 1, 2, 4] },
          ],
        },
      }] };
      yield { candidates: [{
        groundingMetadata: { groundingSupports: [
          { segment: { partIndex: 1, endIndex: Buffer.byteLength(uniqueOrdinal) }, groundingChunkIndices: [3] },
          { segment: { partIndex: 1, text: uniqueOrdinal }, groundingChunkIndices: [3] },
          // Slot 4 is a duplicate of A; its address must still independently resolve.
          { segment: { text: metadataOnly }, groundingChunkIndices: [4] },
          { segment: { text: repeated }, groundingChunkIndices: [0] },
        ] },
        finishReason: 'STOP',
      }] };
    },
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  ));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const response = await fetch('http://127.0.0.1:' + address.port + '/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gemini', messages: [{ role: 'user', content: 'compare sources' }] }),
  });
  assert.equal(response.status, 200);
  const frames = (await response.text()).split('\n\n').filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)) as {
      references?: SearchReference[];
      citationSupports?: CitationSupport[];
      done?: boolean;
    });
  const latestFirst = [...frames].reverse();
  const refs = latestFirst.find((frame) => frame.references)?.references ?? [];
  const supports = latestFirst.find((frame) => frame.citationSupports)?.citationSupports ?? [];
  assert.equal(frames.at(-1)?.done, true);
  assert.deepEqual(refs.map((ref) => ref.url), [sourceA.web.uri, sourceB.web.uri]);
  assert.deepEqual(supports.map((support) => [support.text, support.sourceIds]), [
    [alpha, [refs[0].id]],
    [beta, [refs[1].id]],
    [metadataOnly, [refs[0].id]],
  ]);
});
