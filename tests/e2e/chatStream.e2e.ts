import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import express from 'express';
import { createApp } from '../../server';

const execFileAsync = promisify(execFile);

interface ScriptedUpstreamTurn {
  name: string;
  handle: (res: http.ServerResponse) => void;
}

interface UpstreamCallRecord {
  model: string;
  userPrompt: string;
}

function sseFrame(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

async function runPlaywrightCli(session: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('playwright-cli', [`-s=${session}`, ...args], {
      maxBuffer: 10 * 1024 * 1024,
      timeout: 45_000,
    });
    return stdout;
  } catch (err) {
    const error = err as { code?: string; stderr?: string; stdout?: string; message?: string };
    if (error.code === 'ENOENT') {
      throw new Error(
        'playwright-cli binary not found in PATH. Install @playwright/cli (with Chromium) to run browser E2E tests.'
      );
    }
    throw new Error(
      `playwright-cli ${args[0] ?? ''} failed: ${error.stderr || error.stdout || error.message}`
    );
  }
}

async function startFakeUpstream(queue: ScriptedUpstreamTurn[]) {
  const chatCalls: UpstreamCallRecord[] = [];
  let modelsCalls = 0;

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      modelsCalls += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'luna' }] }));
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let model = '';
        let userPrompt = '';
        try {
          const parsed = JSON.parse(raw) as {
            model?: string;
            messages?: Array<{ role?: string; content?: string }>;
          };
          model = String(parsed.model ?? '');
          const lastUser = [...(parsed.messages ?? [])]
            .reverse()
            .find((m) => m.role === 'user');
          userPrompt = typeof lastUser?.content === 'string' ? lastUser.content : '';
        } catch {
          // Keep empty metadata if malformed
        }

        chatCalls.push({ model, userPrompt });
        const nextTurn = queue.shift();
        if (!nextTurn) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Unexpected extra upstream request in E2E test.' } }));
          return;
        }
        nextTurn.handle(res);
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: `Unhandled fake upstream route: ${req.url}` } }));
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    getChatCalls: () => [...chatCalls],
    getModelsCalls: () => modelsCalls,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

async function startTestAppServer(upstreamBaseUrl: string) {
  const app = createApp({
    upstreamBaseUrl,
    apiKey: 'synthetic-e2e-test-key',
  });

  const distPath = path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.join(distPath, 'index.html');
  let viteClose: (() => Promise<void>) | null = null;

  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      plugins: [
        {
          name: 'disable-hmr-client-ws-e2e',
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
    viteClose = () => vite.close();
  }

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: async () => {
      if (viteClose) await viteClose();
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    },
  };
}

test('browser E2E: control success stream and interrupted stream with single-request retry', async (t) => {
  const queue: ScriptedUpstreamTurn[] = [
    // Turn 1: Control success — streamed chunks + explicit finish_reason stop + [DONE]
    {
      name: 'control-success',
      handle: (res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(sseFrame({ choices: [{ delta: { content: 'Synthetic control ' } }] }));
        res.write(sseFrame({ choices: [{ delta: { content: 'answer complete.' } }] }));
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
    // Turn 2: Interrupted — sends one partial chunk then closes stream WITHOUT completion signal
    {
      name: 'interrupted-partial',
      handle: (res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(
          sseFrame({
            choices: [{ delta: { content: 'Partial synthetic chunk before disconnect.' } }],
          })
        );
        res.end();
      },
    },
    // Turn 3: Retry recovery — sends full response + valid completion signal
    {
      name: 'retry-success',
      handle: (res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(
          sseFrame({
            choices: [{ delta: { content: 'Recovered synthetic answer after retry.' } }],
          })
        );
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
  ];

  const upstream = await startFakeUpstream(queue);
  const appServer = await startTestAppServer(upstream.baseUrl);
  const session = `luma-e2e-${process.pid}-${Date.now()}`;

  t.after(async () => {
    try {
      await runPlaywrightCli(session, ['close']);
    } catch {
      // Session may already be closed
    }
    await appServer.close();
    await upstream.close();
  });

  await runPlaywrightCli(session, ['open', '--browser=chromium', appServer.origin]);
  await runPlaywrightCli(session, ['resize', '1440', '900']);

  // 1. Control success path
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      await page.getByRole('button', { name: /New chat/i }).first().click();
      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('Synthetic control prompt');
      await input.press('Enter');

      const article = page.locator('main article').last();
      await article.getByText('Synthetic control answer complete.').waitFor({ state: 'visible', timeout: 15000 });
      await page.getByRole('button', { name: 'Copy response' }).last().waitFor({ state: 'visible', timeout: 10000 });

      const alertCount = await page.locator('main [role="alert"]').count();
      if (alertCount !== 0) {
        throw new Error('Expected 0 alert elements on successful stream, found ' + alertCount);
      }
    }`,
  ]);

  assert.equal(upstream.getChatCalls().length, 1, 'Control path should send exactly 1 upstream chat call');
  assert.equal(upstream.getChatCalls()[0].model, 'luna');
  assert.equal(upstream.getChatCalls()[0].userPrompt, 'Synthetic control prompt');

  // 2a. Interrupted stream: partial text stays visible, status is interrupted (not complete), Retry available
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      await page.getByRole('button', { name: /New chat/i }).first().click();
      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('Synthetic interrupt prompt');
      await input.press('Enter');

      const article = page.locator('main article').last();
      const alert = article.getByRole('alert');
      await alert.waitFor({ state: 'visible', timeout: 15000 });

      const articleText = await article.innerText();
      if (!articleText.includes('Partial synthetic chunk before disconnect.')) {
        throw new Error('Partial text was lost after interruption: ' + articleText);
      }
      if (!articleText.includes('Response interrupted (partial answer above)')) {
        throw new Error('Expected interrupted heading, got: ' + articleText);
      }

      const copyCount = await article.getByRole('button', { name: 'Copy response' }).count();
      if (copyCount !== 0) {
        throw new Error('Completed action bar should not be rendered on interrupted response');
      }

      const retryBtn = alert.getByRole('button', { name: /Try again/i });
      await retryBtn.waitFor({ state: 'visible', timeout: 5000 });
    }`,
  ]);

  const callsBeforeRetry = upstream.getChatCalls().length;
  assert.equal(callsBeforeRetry, 2, 'Interrupted turn should have sent exactly 1 new upstream chat call');

  // 2b. Click Retry: sends ONLY ONE new request and renders the full recovered answer cleanly
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      const article = page.locator('main article').last();
      const retryBtn = article.getByRole('alert').getByRole('button', { name: /Try again/i });
      await retryBtn.click();

      await article.getByText('Recovered synthetic answer after retry.').waitFor({ state: 'visible', timeout: 15000 });
      await article.getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });

      const remainingAlerts = await page.locator('main [role="alert"]').count();
      if (remainingAlerts !== 0) {
        throw new Error('Expected interrupted alert to clear after retry, found ' + remainingAlerts);
      }
    }`,
  ]);

  const callsAfterRetry = upstream.getChatCalls();
  assert.equal(
    callsAfterRetry.length - callsBeforeRetry,
    1,
    'Clicking Retry must send exactly 1 new upstream chat request'
  );
  assert.equal(callsAfterRetry[2].userPrompt, 'Synthetic interrupt prompt');
  assert.equal(queue.length, 0, 'All scripted upstream turns should have been consumed cleanly');

  // Exercise the browser→app response contract separately from the fake upstream.
  // The real server always frames its terminal event; intercept this response only.
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      const chunk = 'data: {"delta":"Partial browser fixture."}\\n\\n';
      const incomplete = 'data: {"done":true}';
      await page.route('**/api/chat/stream', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'text/event-stream; charset=utf-8',
          body: chunk + incomplete,
        });
      }, { times: 1 });

      await page.getByRole('button', { name: /New chat/i }).first().click();
      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('Synthetic incomplete completion frame');
      await input.press('Enter');

      const article = page.locator('main article').last();
      const alert = article.getByRole('alert');
      await alert.getByText('Response interrupted (partial answer above)').waitFor({
        state: 'visible', timeout: 15000,
      });
      await article.getByText('Partial browser fixture.').waitFor({ state: 'visible' });
      await alert.getByRole('button', { name: /Try again/i }).waitFor({ state: 'visible' });
      if (await article.getByRole('button', { name: 'Copy response' }).count()) {
        throw new Error('Unframed terminal data must not display complete-response controls');
      }
    }`,
  ]);
  assert.equal(upstream.getChatCalls().length, 3, 'Intercepted browser test must not call upstream');

  // Verify zero browser console errors during the E2E flow
  const consoleOutput = await runPlaywrightCli(session, ['console', 'error']);
  assert.match(consoleOutput, /Errors: 0/, `Unexpected browser console errors:\n${consoleOutput}`);
});
