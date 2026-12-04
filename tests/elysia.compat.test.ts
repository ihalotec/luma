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
});
