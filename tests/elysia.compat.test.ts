import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createElysiaApp, startElysiaServer, type StartedElysiaServer } from '../src/server/elysiaApp';

describe('Elysia 2 on Bun compatibility suite', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  test('health, validation, PDF 415, missing keys 503, and unknown /api/* 404 JSON match public contract', async () => {
    const prevKey = process.env.LLM_API_KEY;
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevOpenAi = process.env.OPENAI_API_KEY;
    delete process.env.LLM_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;

    cleanups.push(() => {
      if (prevKey === undefined) delete process.env.LLM_API_KEY;
      else process.env.LLM_API_KEY = prevKey;
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemini;
      if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOpenAi;
    });

    const app = createElysiaApp({
      upstreamBaseUrl: 'https://luma-fixture.invalid/v1',
    });

    const healthRes = await app.handle(new Request('http://localhost/api/health'));
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as {
      ok: boolean;
      models: { luna: { configured: boolean }; gemini: { configured: boolean } };
    };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.models.luna.configured).toBe(false);
    expect(healthJson.models.gemini.configured).toBe(false);

    const emptyRes = await app.handle(
      new Request('http://localhost/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [] }),
      })
    );
    expect(emptyRes.status).toBe(400);

    const badJsonRes = await app.handle(
      new Request('http://localhost/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      })
    );
    expect(badJsonRes.status).toBe(400);
    const badJson = (await badJsonRes.json()) as { error?: string };
    expect(badJson.error).toMatch(/Invalid JSON/i);

    const pdf = { name: 'fixture.pdf', mimeType: 'application/pdf', base64Data: 'JVBERi0=' };
    const pdfRes = await app.handle(
      new Request('http://localhost/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'read', attachments: [pdf] }] }),
      })
    );
    expect(pdfRes.status).toBe(415);
    const pdfJson = (await pdfRes.json()) as { error?: string };
    expect(pdfJson.error).toMatch(/TXT or Markdown/);

    const missingKeyRes = await app.handle(
      new Request('http://localhost/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }),
      })
    );
    expect(missingKeyRes.status).toBe(503);
    const missingKeyJson = (await missingKeyRes.json()) as { error?: string };
    expect(missingKeyJson.error).toMatch(/LLM_API_KEY/);

    const notFoundApi = await app.handle(new Request('http://localhost/api/unknown/endpoint'));
    expect(notFoundApi.status).toBe(404);
    const notFoundJson = (await notFoundApi.json()) as { error?: string };
    expect(notFoundJson.error).toMatch(/not found/i);

    const rootApi404 = await app.handle(new Request('http://localhost/api'));
    expect(rootApi404.status).toBe(404);
  });

  test('Elysia 2 on Bun handles Luna SSE, JSON fallback (stop vs length), /api/models, /api/chat/title, and tool routes', async () => {
    const nativeFetch = globalThis.fetch;
    let upstreamMode: 'sse-stop' | 'sse-eof' | 'json-stop' | 'json-length' | 'title' | 'html-tool' = 'sse-stop';

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('http://127.0.0.1:')) {
        return nativeFetch(input, init);
      }
      if (url === 'https://luma-fixture.invalid/v1/models') {
        return Response.json({ data: [{ id: 'luna' }] });
      }
      expect(url).toBe('https://luma-fixture.invalid/v1/chat/completions');
      if (upstreamMode === 'sse-stop') {
        return new Response(
          'data: {"choices":[{"delta":{"content":"Hello from Elysia"}}]}\n\n' +
            'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
            'data: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      if (upstreamMode === 'sse-eof') {
        return new Response(
          'data: {"choices":[{"delta":{"content":"Partial chunk"}}]}\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      if (upstreamMode === 'json-stop') {
        return Response.json({
          choices: [{ message: { content: 'Non-stream fallback answer' }, finish_reason: 'stop' }],
        });
      }
      if (upstreamMode === 'json-length') {
        return Response.json({
          choices: [{ message: { content: 'Truncated JSON' }, finish_reason: 'length' }],
        });
      }
      if (upstreamMode === 'title') {
        return Response.json({
          choices: [{ message: { content: 'Elysia Migration Summary' }, finish_reason: 'stop' }],
        });
      }
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: 'Rule Card',
                subtitle: 'Interactive HTML',
                summary: 'Built card.',
                html: '<!doctype html><html><body><main>OK</main></body></html>',
              }),
            },
            finish_reason: 'stop',
          },
        ],
      });
    }) as typeof fetch;

    cleanups.push(() => {
      globalThis.fetch = nativeFetch;
    });

    const app = createElysiaApp({
      upstreamBaseUrl: 'https://luma-fixture.invalid/v1',
      apiKey: 'test-key',
    });
    app.listen({ port: 0, hostname: '127.0.0.1' });
    cleanups.push(() => app.stop(true));
    const origin = `http://127.0.0.1:${app.server!.port}`;

    const modelsRes = await nativeFetch(`${origin}/api/models`);
    expect(modelsRes.status).toBe(200);
    const modelsJson = (await modelsRes.json()) as { resolvedModel?: string };
    expect(modelsJson.resolvedModel).toBe('luna');

    const readDeltas = (events: string) =>
      events
        .split('\n\n')
        .filter((f) => f.startsWith('data: '))
        .map((f) => (JSON.parse(f.slice(6)) as { delta?: string }).delta ?? '')
        .join('');

    upstreamMode = 'sse-stop';
    const sseText = await (
      await nativeFetch(`${origin}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
      })
    ).text();
    expect(readDeltas(sseText)).toBe('Hello from Elysia');
    expect(sseText).toContain('"done":true');

    upstreamMode = 'sse-eof';
    const eofText = await (
      await nativeFetch(`${origin}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
      })
    ).text();
    expect(readDeltas(eofText)).toBe('Partial chunk');
    expect(eofText).toContain('interrupted before completion');
    expect(eofText).not.toContain('"done":true');

    upstreamMode = 'json-stop';
    const jsonStopText = await (
      await nativeFetch(`${origin}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
      })
    ).text();
    expect(readDeltas(jsonStopText)).toBe('Non-stream fallback answer');
    expect(jsonStopText).toContain('"done":true');

    upstreamMode = 'json-length';
    const jsonLenText = await (
      await nativeFetch(`${origin}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
      })
    ).text();
    expect(readDeltas(jsonLenText)).toBe('Truncated JSON');
    expect(jsonLenText).toContain('interrupted before completion');
    expect(jsonLenText).not.toContain('"done":true');

    upstreamMode = 'title';
    const titleRes = await nativeFetch(`${origin}/api/chat/title`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'luna',
        messages: [{ role: 'user', content: 'Migrate Express to Elysia 2' }],
      }),
    });
    expect(titleRes.status).toBe(200);
    const titleJson = (await titleRes.json()) as { title?: string };
    expect(titleJson.title).toBe('Elysia Migration Summary');

    upstreamMode = 'html-tool';
    const htmlRes = await nativeFetch(`${origin}/api/tools/html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'luna', prompt: 'build rule card' }),
    });
    expect(htmlRes.status).toBe(200);
    const htmlJson = (await htmlRes.json()) as { title?: string; html?: string; summary?: string };
    expect(htmlJson.title).toBe('Rule Card');
    expect(htmlJson.summary).toBe('Built card.');
    expect(htmlJson.html).toContain('<main>OK</main>');
  });

  test('Elysia 2 on Bun propagates client SSE abort to Gemini stream and marks interrupted steps cleanly', async () => {
    let geminiAborted = false;
    let geminiClosed = false;
    let streamMode: 'interrupt-no-search' | 'wait-abort' = 'interrupt-no-search';

    const app = createElysiaApp({
      geminiApiKey: 'synthetic-gemini-key',
      geminiStreamOverride: ({ abortSignal }) => {
        abortSignal?.addEventListener('abort', () => {
          geminiAborted = true;
        });
        return (async function* () {
          try {
            yield { candidates: [{ content: { parts: [{ text: 'First Gemini chunk' }] } }] };
            if (streamMode === 'wait-abort') {
              await new Promise<void>((resolve) => {
                abortSignal?.addEventListener('abort', () => resolve(), { once: true });
              });
            }
          } finally {
            geminiClosed = true;
          }
        })();
      },
    });
    app.listen({ port: 0, hostname: '127.0.0.1' });
    cleanups.push(() => app.stop(true));
    const origin = `http://127.0.0.1:${app.server!.port}`;

    const interruptedText = await (
      await fetch(`${origin}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gemini',
          useWebSearch: true,
          messages: [{ role: 'user', content: 'Test interrupt' }],
        }),
      })
    ).text();
    const frames = interruptedText
      .split('\n\n')
      .filter((f) => f.startsWith('data: '))
      .map((f) => JSON.parse(f.slice(6)) as { activity?: { id: string; kind: string; status: string }; done?: boolean });

    expect(frames.some((f) => f.activity?.kind === 'research')).toBe(false);
    const writeFrames = frames.filter((f) => f.activity?.id === 'step-write');
    expect(writeFrames[writeFrames.length - 1]?.activity?.status).toBe('interrupted');
    expect(frames.some((f) => f.done === true)).toBe(false);

    streamMode = 'wait-abort';
    const ac = new AbortController();
    const abortRes = await fetch(`${origin}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ac.signal,
      body: JSON.stringify({
        model: 'gemini',
        messages: [{ role: 'user', content: 'Wait and abort' }],
      }),
    });
    const reader = abortRes.body!.getReader();
    await reader.read();
    ac.abort();
    await reader.cancel().catch(() => {});
    await new Promise((r) => setTimeout(r, 80));
    expect(geminiAborted).toBe(true);
    expect(geminiClosed).toBe(true);
  });

  test('startElysiaServer serves Vite dev assets and static dist/ while returning 404 JSON on /api/*', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'luma-dist-'));
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<!doctype html><html><body>dist-spa</body></html>');
    fs.mkdirSync(path.join(tmpDir, 'assets'));
    fs.writeFileSync(path.join(tmpDir, 'assets', 'app.js'), 'console.log("ok");');
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const staticServer: StartedElysiaServer = await startElysiaServer({
      port: 0,
      host: '127.0.0.1',
      distDir: tmpDir,
      preferStaticDist: true,
      quiet: true,
    });
    cleanups.push(() => staticServer.close());

    const spaRes = await fetch(`${staticServer.origin}/chat/some-thread`);
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get('content-type')).toContain('text/html');
    expect(await spaRes.text()).toContain('dist-spa');

    const jsRes = await fetch(`${staticServer.origin}/assets/app.js`);
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers.get('content-type')).toContain('text/javascript');
    expect(await jsRes.text()).toContain('console.log("ok")');

    const api404Res = await fetch(`${staticServer.origin}/api/missing-route`);
    expect(api404Res.status).toBe(404);
    expect(api404Res.headers.get('content-type')).toContain('application/json');
    expect(((await api404Res.json()) as { error: string }).error).toMatch(/not found/i);

    const devServer = await startElysiaServer({
      port: 0,
      host: '127.0.0.1',
      preferStaticDist: false,
      quiet: true,
    });
    cleanups.push(() => devServer.close());

    const devIndex = await fetch(`${devServer.origin}/`);
    expect(devIndex.status).toBe(200);
    expect(devIndex.headers.get('content-type')).toContain('text/html');
    expect(await devIndex.text()).toContain('/src/main.tsx');

    const devMain = await fetch(`${devServer.origin}/src/main.tsx`);
    expect(devMain.status).toBe(200);
    expect(devMain.headers.get('content-type')).toContain('text/javascript');

    const devApi404 = await fetch(`${devServer.origin}/api/not-a-route`);
    expect(devApi404.status).toBe(404);
    expect(devApi404.headers.get('content-type')).toContain('application/json');
  });

  test(
    'real Bun listener keeps SSE open >10s before first token and >10s between tokens without heartbeat frames',
    async () => {
      let requestCount = 0;
      const fakeUpstream = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        idleTimeout: 120,
        fetch(req) {
          const url = new URL(req.url);
          if (url.pathname === '/v1/models') {
            return Response.json({ data: [{ id: 'luna' }] });
          }
          if (url.pathname === '/v1/chat/completions') {
            requestCount += 1;
            const currentReq = requestCount;
            const encoder = new TextEncoder();
            const stream = new ReadableStream<Uint8Array>({
              async start(controller) {
                if (currentReq === 1) {
                  // Hold first token longer than Bun default 10s idleTimeout
                  await Bun.sleep(10_400);
                  controller.enqueue(
                    encoder.encode(
                      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Delayed first token' } }] })}\n\n`
                    )
                  );
                  controller.enqueue(
                    encoder.encode(
                      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`
                    )
                  );
                  controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                  controller.close();
                  return;
                }

                // Request 2: fast first token, then >10s inter-token silence
                controller.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({ choices: [{ delta: { content: 'Part 1 ' } }] })}\n\n`
                  )
                );
                await Bun.sleep(10_400);
                controller.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({ choices: [{ delta: { content: 'Part 2' } }] })}\n\n`
                  )
                );
                controller.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`
                  )
                );
                controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                controller.close();
              },
            });
            return new Response(stream, {
              headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
            });
          }
          return new Response('Not found', { status: 404 });
        },
      });
      cleanups.push(() => fakeUpstream.stop(true));

      const app = createElysiaApp({
        upstreamBaseUrl: `http://127.0.0.1:${fakeUpstream.port}/v1`,
        apiKey: 'synthetic-luna-key',
      });
      app.listen({ port: 0, hostname: '127.0.0.1' });
      cleanups.push(() => app.stop(true));
      const origin = `http://127.0.0.1:${app.server!.port}`;

      const parseSse = (raw: string) => {
        expect(raw).not.toMatch(/^:/m);
        expect(raw).not.toContain('heartbeat');
        return raw
          .split('\n\n')
          .filter((frame) => frame.startsWith('data: '))
          .map((frame) => JSON.parse(frame.slice(6)) as { delta?: string; done?: boolean; error?: string });
      };

      // Case 1: >10s hold before first token
      const res1 = await fetch(`${origin}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Wait 10s+ first token' }] }),
      });
      expect(res1.status).toBe(200);
      const frames1 = parseSse(await res1.text());
      expect(frames1.map((f) => f.delta ?? '').join('')).toBe('Delayed first token');
      expect(frames1.some((f) => f.done === true)).toBe(true);
      expect(frames1.some((f) => Boolean(f.error))).toBe(false);

      // Case 2: >10s pause between token 1 and token 2
      const res2 = await fetch(`${origin}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Wait 10s+ inter-token' }] }),
      });
      expect(res2.status).toBe(200);
      const frames2 = parseSse(await res2.text());
      expect(frames2.map((f) => f.delta ?? '').join('')).toBe('Part 1 Part 2');
      expect(frames2.some((f) => f.done === true)).toBe(true);
      expect(frames2.some((f) => Boolean(f.error))).toBe(false);
    },
    35_000
  );

  test('real Bun listener aborts upstream before 1st token and after 1st token for Luna and Gemini', async () => {
    let lunaMode: 'before-first' | 'after-first' = 'before-first';
    let lunaBeforeAborted = false;
    let lunaAfterAborted = false;
    let lunaBeforeArrived: (() => void) | null = null;
    const lunaBeforeArrivedPromise = new Promise<void>((resolve) => {
      lunaBeforeArrived = resolve;
    });

    const fakeUpstream = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      idleTimeout: 120,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/v1/models') {
          return Response.json({ data: [{ id: 'luna' }] });
        }
        if (url.pathname === '/v1/chat/completions') {
          if (lunaMode === 'before-first') {
            lunaBeforeArrived?.();
            return new Promise<Response>((_resolve, reject) => {
              req.signal.addEventListener(
                'abort',
                () => {
                  lunaBeforeAborted = true;
                  reject(new DOMException('Aborted', 'AbortError'));
                },
                { once: true }
              );
            });
          }
          const encoder = new TextEncoder();
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({ choices: [{ delta: { content: 'First Luna token' } }] })}\n\n`
                )
              );
              req.signal.addEventListener(
                'abort',
                () => {
                  lunaAfterAborted = true;
                  try {
                    controller.close();
                  } catch {
                    // Already closed
                  }
                },
                { once: true }
              );
            },
            cancel() {
              lunaAfterAborted = true;
            },
          });
          return new Response(stream, {
            headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
          });
        }
        return new Response('Not found', { status: 404 });
      },
    });
    cleanups.push(() => fakeUpstream.stop(true));

    let geminiBeforeAborted = false;
    let geminiBeforeClosed = false;
    let geminiBeforeArrived: (() => void) | null = null;
    const geminiBeforeArrivedPromise = new Promise<void>((resolve) => {
      geminiBeforeArrived = resolve;
    });

    const app = createElysiaApp({
      upstreamBaseUrl: `http://127.0.0.1:${fakeUpstream.port}/v1`,
      apiKey: 'synthetic-luna-key',
      geminiApiKey: 'synthetic-gemini-key',
      geminiStreamOverride: ({ abortSignal }) => {
        abortSignal?.addEventListener('abort', () => {
          geminiBeforeAborted = true;
        });
        return (async function* () {
          try {
            geminiBeforeArrived?.();
            await new Promise<void>((resolve) => {
              abortSignal?.addEventListener('abort', () => resolve(), { once: true });
            });
            yield* [];
          } finally {
            geminiBeforeClosed = true;
          }
        })();
      },
    });
    app.listen({ port: 0, hostname: '127.0.0.1' });
    cleanups.push(() => app.stop(true));
    const origin = `http://127.0.0.1:${app.server!.port}`;

    // 1. Luna client abort BEFORE 1st token (response headers arrive immediately with SSE; upstream hasn't responded yet)
    lunaMode = 'before-first';
    const acBefore = new AbortController();
    const resBefore = await fetch(`${origin}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: acBefore.signal,
      body: JSON.stringify({ messages: [{ role: 'user', content: 'abort before first' }] }),
    });
    const beforeReader = resBefore.body!.getReader();
    await lunaBeforeArrivedPromise;
    await Bun.sleep(40);
    acBefore.abort();
    await beforeReader.cancel().catch(() => {});
    await Bun.sleep(100);
    expect(lunaBeforeAborted).toBe(true);

    // 2. Luna client abort AFTER 1st token
    lunaMode = 'after-first';
    const acAfter = new AbortController();
    const resAfter = await fetch(`${origin}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: acAfter.signal,
      body: JSON.stringify({ messages: [{ role: 'user', content: 'abort after first' }] }),
    });
    const readerAfter = resAfter.body!.getReader();
    let sawFirstDelta = false;
    const decoder = new TextDecoder();
    while (!sawFirstDelta) {
      const { done, value } = await readerAfter.read();
      if (done) break;
      if (decoder.decode(value).includes('First Luna token')) {
        sawFirstDelta = true;
      }
    }
    expect(sawFirstDelta).toBe(true);
    acAfter.abort();
    await readerAfter.cancel().catch(() => {});
    await Bun.sleep(100);
    expect(lunaAfterAborted).toBe(true);

    // 3. Gemini client abort BEFORE 1st token
    const acGeminiBefore = new AbortController();
    const resGeminiBefore = await fetch(`${origin}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: acGeminiBefore.signal,
      body: JSON.stringify({ model: 'gemini', messages: [{ role: 'user', content: 'abort gemini pre' }] }),
    });
    const geminiReader = resGeminiBefore.body!.getReader();
    await geminiBeforeArrivedPromise;
    await Bun.sleep(40);
    acGeminiBefore.abort();
    await geminiReader.cancel().catch(() => {});
    await Bun.sleep(100);
    expect(geminiBeforeAborted).toBe(true);
    expect(geminiBeforeClosed).toBe(true);
  });

  test('real Bun listener preserves partial text on truncated SSE -> interrupted and recovers on single Retry', async () => {
    let completionsCalls = 0;
    const fakeUpstream = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      idleTimeout: 120,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/v1/models') {
          return Response.json({ data: [{ id: 'luna' }] });
        }
        if (url.pathname === '/v1/chat/completions') {
          completionsCalls += 1;
          if (completionsCalls === 1) {
            return new Response(
              `data: ${JSON.stringify({ choices: [{ delta: { content: 'Partial from Bun' } }] })}\n\n`,
              { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }
            );
          }
          return new Response(
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'Recovered full reply' } }] })}\n\n` +
              `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n` +
              'data: [DONE]\n\n',
            { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }
          );
        }
        return new Response('Not found', { status: 404 });
      },
    });
    cleanups.push(() => fakeUpstream.stop(true));

    const app = createElysiaApp({
      upstreamBaseUrl: `http://127.0.0.1:${fakeUpstream.port}/v1`,
      apiKey: 'synthetic-luna-key',
    });
    app.listen({ port: 0, hostname: '127.0.0.1' });
    cleanups.push(() => app.stop(true));
    const origin = `http://127.0.0.1:${app.server!.port}`;

    // Attempt 1: truncated SSE without [DONE] / stop -> interrupted terminal frame & preserves partial text
    const res1 = await fetch(`${origin}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'truncate test' }] }),
    });
    const text1 = await res1.text();
    expect(text1).toContain('"delta":"Partial from Bun"');
    expect(text1).toContain('"status":"interrupted"');
    expect(text1).toContain('interrupted before completion');
    expect(text1).not.toContain('"done":true');
    expect(completionsCalls).toBe(1);

    // Retry (1 request): recovers cleanly
    const res2 = await fetch(`${origin}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'truncate test' }] }),
    });
    const text2 = await res2.text();
    expect(text2).toContain('"delta":"Recovered full reply"');
    expect(text2).toContain('"done":true');
    expect(completionsCalls).toBe(2);
  });
});
