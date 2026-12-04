import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../../server';
import { streamChatCompletion } from '../services/api';
import type { Attachment, ChatMessage } from '../types/chat';
import { excludeSkippedPdfs, validateFileForAttachment } from './chatLogic';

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
  globalThis.fetch = async (url) => {
    calls += 1;
    if (url === 'https://luma-fixture.invalid/v1/models') return Response.json({ data: [{ id: 'luna' }] });
    assert.equal(url, 'https://luma-fixture.invalid/v1/chat/completions');
    return new Response(upstreamBody, { headers: { 'Content-Type': upstreamType } });
  };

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
  globalThis.fetch = async () => new Response(payload);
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

