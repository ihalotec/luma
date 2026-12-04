import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../../server';
import { streamChatCompletion } from '../services/api';
import type { ChatMessage } from '../types/chat';
import { validateFileForAttachment } from './chatLogic';

test('attachment validation rejects PDF and accepts plain text', () => {
  assert.match(validateFileForAttachment({ name: 'fixture.PDF', type: '', size: 120 }, 0).error ?? '', /PDF/);
  assert.equal(validateFileForAttachment({ name: 'fixture.txt', type: 'text/plain', size: 120 }, 0).valid, true);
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
    return new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  let calls = 0;
  let upstreamBody = '';
  let upstreamType = 'text/event-stream';
  const line = (data: unknown) => 'data: ' + JSON.stringify(data) + '\n\n';
  const readDeltas = (events: string) => events.split('\n\n').filter((frame) => frame.startsWith('data: '))
    .map((frame) => (JSON.parse(frame.slice(6)) as { delta?: string }).delta ?? '').join('');
  const delta = line({ choices: [{ delta: { content: 'partial answer' } }] });
  function send(body: unknown) {
    return nativeFetch(origin + '/api/chat/stream', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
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
  upstreamBody = JSON.stringify({ choices: [{ message: { content: 'JSON fallback' } }] });
  body = await (await send(plain)).text();
  assert.equal(readDeltas(body), 'JSON fallback');
  assert.match(body, /"done":true/);
});

test('browser client preserves partial text and rejects EOF without a complete terminal event', async (t) => {
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; });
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
