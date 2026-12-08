import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { GeminiStreamChunkLike } from '../../src/server/types';

const execFileAsync = promisify(execFile);

interface ScriptedLunaTurn {
  name: string;
  handle: (req: http.IncomingMessage, res: http.ServerResponse, markAborted: () => void) => void;
}

interface ScriptedGeminiTurn {
  name: string;
  handle: (req: http.IncomingMessage, res: http.ServerResponse, markAborted: () => void) => void;
}

interface TitleTurnConfig {
  title: string;
  delayMs?: number;
}

interface UpstreamCallRecord {
  provider: 'luna' | 'gemini';
  model: string;
  userPrompt: string;
}

function sseFrame(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function geminiChunkLine(chunk: GeminiStreamChunkLike): string {
  return `${JSON.stringify(chunk)}\n`;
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

async function startDualFakeUpstream(params: {
  lunaQueue: ScriptedLunaTurn[];
  geminiQueue: ScriptedGeminiTurn[];
  titleQueue: TitleTurnConfig[];
}) {
  const chatCalls: UpstreamCallRecord[] = [];
  const titleCalls: Array<{ provider: 'luna' | 'gemini' }> = [];
  const abortedTurns: string[] = [];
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
        let isStreaming = true;
        try {
          const parsed = JSON.parse(raw) as {
            model?: string;
            stream?: boolean;
            messages?: Array<{ role?: string; content?: string }>;
          };
          model = String(parsed.model ?? '');
          isStreaming = parsed.stream !== false;
          const lastUser = [...(parsed.messages ?? [])]
            .reverse()
            .find((m) => m.role === 'user');
          userPrompt = typeof lastUser?.content === 'string' ? lastUser.content : '';
        } catch {
          // Keep empty metadata if malformed
        }

        if (!isStreaming) {
          titleCalls.push({ provider: 'luna' });
          const nextTitle = params.titleQueue.shift() ?? { title: 'Luna Auto Topic' };
          const respond = () => {
            if (res.writableEnded) return;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                choices: [{ message: { content: nextTitle.title } }],
              })
            );
          };
          if (nextTitle.delayMs && nextTitle.delayMs > 0) {
            setTimeout(respond, nextTitle.delayMs);
          } else {
            respond();
          }
          return;
        }

        chatCalls.push({ provider: 'luna', model, userPrompt });
        const nextTurn = params.lunaQueue.shift();
        if (!nextTurn) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Unexpected extra Luna upstream request in E2E test.' } }));
          return;
        }
        let marked = false;
        const markAborted = () => {
          if (!marked) {
            marked = true;
            abortedTurns.push(nextTurn.name);
          }
        };
        res.on('close', () => {
          if (!res.writableEnded) {
            markAborted();
          }
        });
        nextTurn.handle(req, res, markAborted);
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/gemini/stream') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let model = 'gemini-4-hydrogen';
        let userPrompt = '';
        try {
          const parsed = JSON.parse(raw) as {
            model?: string;
            contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
          };
          model = String(parsed.model ?? model);
          const lastUser = [...(parsed.contents ?? [])]
            .reverse()
            .find((entry) => entry.role === 'user');
          userPrompt = lastUser?.parts?.map((p) => p.text ?? '').join('') ?? '';
        } catch {
          // Ignore
        }
        chatCalls.push({ provider: 'gemini', model, userPrompt });
        const nextTurn = params.geminiQueue.shift();
        if (!nextTurn) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end('Unexpected extra Gemini upstream request in E2E test.');
          return;
        }
        let marked = false;
        const markAborted = () => {
          if (!marked) {
            marked = true;
            abortedTurns.push(nextTurn.name);
          }
        };
        res.on('close', () => {
          if (!res.writableEnded) {
            markAborted();
          }
        });
        nextTurn.handle(req, res, markAborted);
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/gemini/title') {
      titleCalls.push({ provider: 'gemini' });
      const nextTitle = params.titleQueue.shift() ?? { title: 'Gemini Auto Topic' };
      const respond = () => {
        if (res.writableEnded) return;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ title: nextTitle.title }));
      };
      if (nextTitle.delayMs && nextTitle.delayMs > 0) {
        setTimeout(respond, nextTitle.delayMs);
      } else {
        respond();
      }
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
    origin: `http://127.0.0.1:${address.port}`,
    lunaBaseUrl: `http://127.0.0.1:${address.port}/v1`,
    getChatCalls: () => [...chatCalls],
    getTitleCalls: () => [...titleCalls],
    getAbortedTurns: () => [...abortedTurns],
    getModelsCalls: () => modelsCalls,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

async function startBunElysiaServer(lunaBaseUrl: string, geminiOrigin: string) {
  const proc = spawn('bun', ['run', 'tests/e2e/bunE2eServer.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      LUMA_E2E_LUNA_BASE_URL: lunaBaseUrl,
      LUMA_E2E_GEMINI_ORIGIN: geminiOrigin,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const origin = await new Promise<string>((resolve, reject) => {
    let stdoutBuf = '';
    let stderrBuf = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`Timed out waiting for Bun Elysia E2E server. stderr: ${stderrBuf}`));
    }, 15_000);

    proc.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      const match = /^READY (http:\/\/[^\r\n]+)/m.exec(stdoutBuf);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Bun Elysia E2E server exited prematurely (${code}): ${stderrBuf}`));
    });
  });

  return {
    origin,
    close: async () => {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await Promise.race([
          once(proc, 'exit'),
          new Promise((r) => setTimeout(r, 2000)).then(() => {
            if (proc.exitCode === null) proc.kill('SIGKILL');
          }),
        ]);
      }
    },
  };
}

test('browser E2E on Elysia 2 + Bun: Activity & Sources, citations/mobile drawer, Stop/abort, truncated SSE/error + Retry, and auto-title guards across Luna & Gemini', async (t) => {
  let stopGateRelease: (() => void) | null = null;

  const lunaQueue: ScriptedLunaTurn[] = [
    // Turn L1: Luna normal answer WITHOUT web search, with split <think> tags & reasoning_content (verifies redaction & no fabricated research)
    {
      name: 'luna-no-search',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(
          sseFrame({
            choices: [{ delta: { reasoning_content: 'PRIVATE_LUNA_REASONING_FIELD' } }],
          })
        );
        res.write(
          sseFrame({
            choices: [{ delta: { content: 'Luna <thi' } }],
          })
        );
        res.write(
          sseFrame({
            choices: [{ delta: { content: 'nk>PRIVATE_LUNA_SPLIT_REASONING</thi' } }],
          })
        );
        res.write(
          sseFrame({
            choices: [{ delta: { content: 'nk>direct answer without web search.' } }],
          })
        );
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
    // Turn L1b: Luna response WITH unmapped citations array and literal [1] prose (must show Sources box, NO clickable inline [1])
    {
      name: 'luna-unmapped-citations',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(
          sseFrame({
            citations: [
              'https://luna-unmapped.example.org/one',
              'https://luna-unmapped.example.org/two',
            ],
            choices: [
              {
                delta: {
                  content: 'Luna mentions item [1] and item [2] without claim mapping.',
                },
              },
            ],
          })
        );
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
    // Turn L2: Retry recovery after truncated final SSE frame
    {
      name: 'luna-retry-after-truncated-eof',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(
          sseFrame({
            choices: [{ delta: { content: 'Recovered cleanly after truncated frame.' } }],
          })
        );
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
    // Turn L3: Upstream 500 failure
    {
      name: 'luna-http-500',
      handle: (_req, res) => {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Synthetic provider outage' } }));
      },
    },
    // Turn L4: Retry recovery after 500 failure
    {
      name: 'luna-retry-after-500',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(
          sseFrame({
            choices: [{ delta: { content: 'Recovered after HTTP 500 error.' } }],
          })
        );
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
    // Turn L5: Manual-rename race chat (normal Luna reply; delayed title returns later)
    {
      name: 'luna-manual-rename-race',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(sseFrame({ choices: [{ delta: { content: 'Reply for manual rename test.' } }] }));
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
    // Turn L6: Temporary chat turn (must NOT call /api/chat/title)
    {
      name: 'luna-temp-chat',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(sseFrame({ choices: [{ delta: { content: 'Temporary reply.' } }] }));
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
    // Turn L7: Chat with auto-titles disabled in Settings (must NOT call /api/chat/title)
    {
      name: 'luna-titles-disabled',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(sseFrame({ choices: [{ delta: { content: 'Reply when auto-title disabled.' } }] }));
        res.write(sseFrame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        res.write('data: [DONE]\n\n');
        res.end();
      },
    },
  ];

  const geminiQueue: ScriptedGeminiTurn[] = [
    // Turn G1: Gemini answer WITH search queries, duplicate URL chunks, groundingSupports claim mappings, literal [1], and thought part
    {
      name: 'gemini-with-search',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.write(
          geminiChunkLine({
            candidates: [
              {
                groundingMetadata: {
                  webSearchQueries: ['elysia 2 bun streaming', 'perplexity citations ux'],
                  groundingChunks: [
                    { web: { uri: 'https://example.com/elysia-docs', title: 'Elysia 2 Docs' } },
                    { web: { uri: 'https://example.org/citation-ux', title: 'Citation Drawer UX' } },
                    { web: { uri: 'https://example.com/elysia-docs', title: 'Elysia 2 Docs Mirror' } },
                  ],
                },
                content: {
                  parts: [{ text: 'PRIVATE_GEMINI_THOUGHT_MUST_NOT_LEAK', thought: true }],
                },
              },
            ],
          })
        );
        res.write(
          geminiChunkLine({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: 'Note [1] in plain prose stays unclickable. **Elysia 2 serves native Bun streams.** Accessible drawers keep mobile sources readable.\n\nRepeated claim should not gain a chip.\n\nRepeated claim should not gain a chip.\n\n- Nested parent claim has no inline chip.\n  - Child detail.\n\nNested parent claim has no inline chip.\n\n##### Lower heading claim has no inline chip.\n\n###### Another lower heading claim has no inline chip.\n\nLower heading claim has no inline chip.\n\nAnother lower heading claim has no inline chip.',
                    },
                  ],
                },
                groundingMetadata: {
                  groundingSupports: [
                    {
                      segment: { text: 'Elysia 2 serves native Bun streams.' },
                      groundingChunkIndices: [0, 2],
                    },
                    {
                      segment: { text: 'SYNTHETIC_UNPUBLISHED_GROUNDING' },
                      groundingChunkIndices: [1],
                    },
                    {
                      segment: { text: 'Accessible drawers keep mobile sources readable.' },
                      groundingChunkIndices: [1],
                    },
                    {
                      segment: { text: 'Repeated claim should not gain a chip.' },
                      groundingChunkIndices: [0],
                    },
                    {
                      segment: { text: 'Nested parent claim has no inline chip.' },
                      groundingChunkIndices: [0],
                    },
                    {
                      segment: { text: 'Lower heading claim has no inline chip.' },
                      groundingChunkIndices: [0],
                    },
                    {
                      segment: { text: 'Another lower heading claim has no inline chip.' },
                      groundingChunkIndices: [0],
                    },
                  ],
                },
                finishReason: 'STOP',
              },
            ],
          })
        );
        res.end();
      },
    },
    // Turn G1b: Two Gemini events both have parts[0], followed by delayed citation metadata
    // Unprovable span must stay in Sources only with ZERO inline citation buttons
    {
      name: 'gemini-two-events-delayed-citations',
      handle: (_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.write(
          geminiChunkLine({
            candidates: [{ content: { parts: [{ text: 'First parts-zero sentence. ' }] } }],
          })
        );
        res.write(
          geminiChunkLine({
            candidates: [{ content: { parts: [{ text: 'Second parts-zero sentence.' }] } }],
          })
        );
        res.write(
          geminiChunkLine({
            candidates: [
              {
                groundingMetadata: {
                  webSearchQueries: ['delayed parts zero'],
                  groundingChunks: [
                    { web: { uri: 'https://delayed-a.example.com/doc', title: 'Delayed Source Alpha' } },
                    { web: { uri: 'https://delayed-b.example.com/doc', title: 'Delayed Source Beta' } },
                  ],
                  groundingSupports: [
                    {
                      segment: { partIndex: 0, startIndex: 0, endIndex: 26 },
                      groundingChunkIndices: [0],
                    },
                    {
                      segment: { startIndex: 0, endIndex: 27 },
                      groundingChunkIndices: [1],
                    },
                  ],
                },
                finishReason: 'STOP',
              },
            ],
          })
        );
        res.end();
      },
    },
    // Turn G2: Slow Gemini stream interrupted by Stop button (tests upstream abort propagation)
    {
      name: 'gemini-stop-abort',
      handle: (_req, res, markAborted) => {
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.write(
          geminiChunkLine({
            candidates: [{ content: { parts: [{ text: 'Partial Gemini streaming text...' }] } }],
          })
        );
        const timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.write(
              geminiChunkLine({
                candidates: [{ content: { parts: [{ text: ' should not finish.' }] }, finishReason: 'STOP' }],
              })
            );
            res.end();
          }
        }, 15_000);
        stopGateRelease = () => clearTimeout(timer);
        res.on('close', () => {
          clearTimeout(timer);
          if (!res.writableEnded) markAborted();
        });
      },
    },
  ];

  const titleQueue: TitleTurnConfig[] = [
    { title: 'Luna Auto Topic' },
    { title: 'Truncated Recovery Topic' },
    { title: 'Stale Delayed Title', delayMs: 900 },
  ];

  const upstream = await startDualFakeUpstream({ lunaQueue, geminiQueue, titleQueue });
  const appServer = await startBunElysiaServer(upstream.lunaBaseUrl, upstream.origin);
  const session = `luma-e2e-${process.pid}-${Date.now()}`;

  t.after(async () => {
    stopGateRelease?.();
    try {
      await runPlaywrightCli(session, ['close']);
    } catch {
      // Session may already be closed
    }
    await appServer.close();
    await upstream.close();
  });

  // Verify unknown /api/* returns 404 JSON directly from live Elysia 2 server before opening Chromium
  const api404 = await fetch(`${appServer.origin}/api/unknown-e2e-check`);
  assert.equal(api404.status, 404);
  const api404Json = (await api404.json()) as { error?: string };
  assert.match(api404Json.error ?? '', /not found/i);

  await runPlaywrightCli(session, ['open', '--browser=chromium', appServer.origin]);
  await runPlaywrightCli(session, ['resize', '1440', '900']);

  // 1. Luna without search + independent Activity panel + Gemini with search/citations + desktop panel & mobile drawer
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      // Start fresh persistent chat with Luna
      await page.getByRole('button', { name: 'New chat', exact: true }).click();
      // The two attachment hints must agree with the real picker (no unsupported PDF).
      await page.getByText('Summarize notes, receipts, or screenshots', { exact: true })
        .waitFor({ state: 'visible', timeout: 5000 });
      const filePicker = page.locator('input[type="file"][accept*="image/gif"]');
      if (await filePicker.getAttribute('accept') !== 'image/png,image/jpeg,image/webp,image/gif,.txt,.md,.csv,.json') {
        throw new Error('Unexpected attachment picker formats');
      }
      await filePicker.evaluate((element) => {
        const files = new DataTransfer();
        files.items.add(new File(['synthetic'], 'fixture.gif', { type: 'image/gif' }));
        element.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: files }));
      });
      await page.getByText('PNG, JPG, WebP, GIF, TXT, Markdown, CSV, or JSON', { exact: true })
        .waitFor({ state: 'visible', timeout: 5000 });
      await filePicker.evaluate((element) => {
        // Clear the overlay with an empty drop; do not attach anything to chat.
        element.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: new DataTransfer() }));
      });
      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('First question for Luna');
      await input.press('Enter');

      const firstArticle = page.locator('main article').nth(0);
      await firstArticle.getByText('Luna direct answer without web search.').waitFor({ state: 'visible', timeout: 15000 });
      await firstArticle.getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });

      // Keyboard toggle Activity #1 open and keep it open
      const firstToggle = firstArticle.locator('button[aria-controls^="activity-panel-"]');
      await firstToggle.focus();
      await firstToggle.press('Enter');
      const expandedFirst = await firstToggle.getAttribute('aria-expanded');
      if (expandedFirst !== 'true') throw new Error('Expected Activity 1 to expand via keyboard');

      const firstPanelText = await firstArticle.locator('[role="region"][aria-label="Answer activity timeline"]').innerText();
      if (/searching|web search|researching/i.test(firstPanelText)) {
        throw new Error('Must not invent search steps when provider returned none: ' + firstPanelText);
      }
      const firstArticleText = await firstArticle.innerText();
      if (/PRIVATE_LUNA_SPLIT_REASONING|PRIVATE_LUNA_REASONING_FIELD|Reasoning notes/i.test(firstArticleText)) {
        throw new Error('Private Luna reasoning trace leaked into UI: ' + firstArticleText);
      }

      // Turn L1b: Luna response WITH unmapped citations URLs & literal [1] prose (must render Sources box, ZERO inline citation buttons)
      await input.fill('Luna unmapped citations turn');
      await input.press('Enter');
      const unmappedArticle = page.locator('main article').nth(1);
      await unmappedArticle.getByText('Luna mentions item [1] and item [2] without claim mapping.').waitFor({ state: 'visible', timeout: 15000 });
      await unmappedArticle.getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });
      const unmappedProseButtons = await unmappedArticle.locator('.luma-prose button').count();
      if (unmappedProseButtons !== 0) {
        throw new Error('Unmapped Luna citations must NOT create clickable inline citation buttons, found ' + unmappedProseButtons);
      }
      if ((await unmappedArticle.getByText('Sources (2)').count()) === 0) {
        throw new Error('Expected Sources (2) card header for unmapped Luna URLs');
      }

      // Switch model to Gemini in same thread
      await page.getByRole('button', { name: /Model luna/i }).click();
      await page.getByRole('menuitemradio', { name: /Gemini/i }).click();

      await input.fill('Second question for Gemini with grounded claim sources');
      await input.press('Enter');

      const geminiArticle = page.locator('main article').nth(2);
      await geminiArticle.getByText(/Elysia 2 serves native Bun streams\./).waitFor({ state: 'visible', timeout: 15000 });
      await geminiArticle.getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });

      // Verify duplicate chunk URL was merged into 2 unique Sources (not 3)
      if ((await geminiArticle.getByText('Sources (2)').count()) === 0) {
        throw new Error('Expected duplicate URL in groundingChunks to merge into Sources (2)');
      }

      // Verify ONLY the 2 grounded claims get clickable inline buttons (plain [1] and ambiguous/nested/lower-heading claims stay unclickable)
      const geminiProseButtons = geminiArticle.locator('.luma-prose button');
      if ((await geminiProseButtons.count()) !== 2) {
        throw new Error('Expected exactly 2 grounded inline citation buttons, got ' + (await geminiProseButtons.count()));
      }

      if ((await geminiArticle.getByText('Repeated claim should not gain a chip.', { exact: true }).count()) !== 2) {
        throw new Error('Both ambiguous claim locations must retain text and remain uncited');
      }

      for (const selector of ['li', 'h5', 'h6']) {
        const context = geminiArticle.locator('.luma-prose ' + selector).filter({ hasText: /claim has no inline chip/ }).first();
        await context.waitFor({ state: 'visible' });
        if (await context.locator('button[data-source-id]').count()) {
          throw new Error('Ambiguous claim incorrectly gained a chip in ' + selector);
        }
      }

      // Activity 1 must still be expanded independently, Gemini Activity starts collapsed
      if ((await firstToggle.getAttribute('aria-expanded')) !== 'true') {
        throw new Error('Activity 1 was auto-collapsed when Gemini streamed');
      }
      const secondToggle = geminiArticle.locator('button[aria-controls^="activity-panel-"]');
      if ((await secondToggle.getAttribute('aria-expanded')) !== 'false') {
        throw new Error('Gemini Activity should start collapsed independently of Activity 1');
      }

      // Expand Gemini Activity AFTER completion and verify provider queries & zero private thoughts
      await secondToggle.click();
      const secondPanelText = await geminiArticle.locator('[role="region"][aria-label="Answer activity timeline"]').innerText();
      if (!secondPanelText.includes('elysia 2 bun streaming') || !secondPanelText.includes('perplexity citations ux')) {
        throw new Error('Expected provider queries in Gemini Activity timeline: ' + secondPanelText);
      }
      const pageBody = await page.locator('body').innerText();
      if (
        pageBody.includes('SYNTHETIC_UNPUBLISHED_GROUNDING') ||
        pageBody.includes('PRIVATE_GEMINI_THOUGHT_MUST_NOT_LEAK') ||
        pageBody.includes('PRIVATE_LUNA_SPLIT_REASONING') ||
        pageBody.includes('PRIVATE_LUNA_REASONING_FIELD') ||
        pageBody.includes('Reasoning notes')
      ) {
        throw new Error('Private reasoning or unpublished metadata leaked to DOM');
      }
      const storedHistory = await page.evaluate(() => window.localStorage.getItem('luma_workspace_threads_v2') || '');
      if (
        storedHistory.includes('SYNTHETIC_UNPUBLISHED_GROUNDING') ||
        storedHistory.includes('PRIVATE_GEMINI_THOUGHT_MUST_NOT_LEAK') ||
        storedHistory.includes('PRIVATE_LUNA_SPLIT_REASONING') ||
        storedHistory.includes('PRIVATE_LUNA_REASONING_FIELD') ||
        /"thinking"\s*:/.test(storedHistory)
      ) {
        throw new Error('Private reasoning or unpublished metadata leaked into persisted localStorage history');
      }

      // Desktop claim citation #1 -> right <aside aria-label="Sources"> highlights ref-1 (Elysia 2 Docs)
      await geminiProseButtons.nth(0).click();
      const desktopAside = page.locator('aside[aria-label="Sources"]');
      await desktopAside.waitFor({ state: 'visible', timeout: 5000 });
      const highlighted1 = desktopAside.locator('li[data-source-id="ref-1"][aria-current="true"]');
      await highlighted1.waitFor({ state: 'visible', timeout: 5000 });
      if (!(await highlighted1.innerText()).includes('Elysia 2 Docs')) {
        throw new Error('Expected claim 1 click to highlight Elysia 2 Docs');
      }
      await desktopAside.getByRole('button', { name: 'Close sources panel' }).click();
      await desktopAside.waitFor({ state: 'hidden', timeout: 5000 });

      // Mobile viewport claim citation #2 -> accessible dialog drawer highlights ref-2 (Citation Drawer UX)
      await page.keyboard.press('Control+b');
      await page.keyboard.press('Control+b');
      await page.setViewportSize({ width: 390, height: 844 });
      await geminiProseButtons.nth(1).click();
      const mobileDrawer = page.getByRole('dialog', { name: 'Sources' });
      await mobileDrawer.waitFor({ state: 'visible', timeout: 5000 });
      const highlighted2 = mobileDrawer.locator('li[data-source-id="ref-2"][aria-current="true"]');
      await highlighted2.waitFor({ state: 'visible', timeout: 5000 });
      if (!(await highlighted2.innerText()).includes('Citation Drawer UX')) {
        throw new Error('Expected claim 2 click to highlight Citation Drawer UX');
      }
      await page.keyboard.press('Escape');
      await mobileDrawer.waitFor({ state: 'hidden', timeout: 5000 });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.keyboard.press('Control+b');

      // Turn G1b: Two Gemini parts[0] events + delayed citation metadata -> Sources shown, ZERO inline buttons
      await input.fill('Two parts zero events with delayed citations');
      await input.press('Enter');
      const delayedArticle = page.locator('main article').nth(3);
      await delayedArticle.getByText('First parts-zero sentence. Second parts-zero sentence.').waitFor({ state: 'visible', timeout: 15000 });
      await delayedArticle.getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });
      if ((await delayedArticle.getByText('Sources (2)').count()) === 0) {
        throw new Error('Expected Sources (2) card header for two-event parts[0] delayed metadata fallback');
      }
      if ((await delayedArticle.locator('.luma-prose button[data-source-id]').count()) !== 0) {
        throw new Error('Delayed citation metadata across two parts[0] events must NOT create inline citation buttons');
      }
    }`,
  ]);

  assert.equal(
    upstream.getTitleCalls().length,
    1,
    'Persistent multi-turn conversation should call /api/chat/title only once on turn 1'
  );

  // 2. Verify sidebar auto-renamed thread 1, then test Gemini Stop mid-stream + upstream abort
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      await page.getByRole('button', { name: 'Luna Auto Topic', exact: true }).waitFor({ state: 'visible', timeout: 10000 });

      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('Slow Gemini stream to stop');
      await input.press('Enter');

      const fourthArticle = page.locator('main article').nth(4);
      await fourthArticle.getByText('Partial Gemini streaming text...').waitFor({ state: 'visible', timeout: 15000 });
      await page.getByRole('button', { name: 'Stop generating' }).click();

      const stoppedStatus = fourthArticle.getByRole('status');
      await stoppedStatus.waitFor({ state: 'visible', timeout: 10000 });
      if (!(await stoppedStatus.innerText()).includes('Response stopped')) {
        throw new Error('Expected Response stopped status');
      }

      // Expand stopped activity timeline: active step must be stopped, never done
      const toggle = fourthArticle.locator('button[aria-controls^="activity-panel-"]');
      await toggle.click();
      const stoppedSteps = await fourthArticle.locator('[data-step-status="stopped"]').count();
      if (stoppedSteps === 0) {
        throw new Error('Expected at least one step with data-step-status="stopped"');
      }
    }`,
  ]);

  await new Promise((r) => setTimeout(r, 120));
  assert.ok(
    upstream.getAbortedTurns().includes('gemini-stop-abort'),
    'Stopping Gemini stream must abort the upstream connection'
  );

  // 3. Truncated SSE terminal frame (missing \n\n) + HTTP 500 error + single-request Retry (switch back to Luna)
  const callsBeforeTruncated = upstream.getChatCalls().length;
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      await page.getByRole('button', { name: 'New chat', exact: true }).click();
      await page.getByRole('button', { name: /Model Gemini/i }).click();
      await page.getByRole('menuitemradio', { name: /^luna/i }).click();

      // Intercept ONE request to simulate a truncated final SSE frame missing double-newline
      await page.route('**/api/chat/stream', async (route) => {
        await route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
          body: 'data: {"activity":{"id":"step-write","kind":"write","label":"Writing answer","status":"running"}}\\n\\ndata: {"delta":"Partial before truncated done."}\\n\\ndata: {"done":true}',
        });
      });

      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('Truncated SSE prompt');
      await input.press('Enter');

      const article = page.locator('main article').last();
      const alert = article.getByRole('alert');
      await alert.waitFor({ state: 'visible', timeout: 15000 });
      const articleText = await article.innerText();
      if (!articleText.includes('Partial before truncated done.')) {
        throw new Error('Partial text lost on truncated SSE frame');
      }
      if (!articleText.includes('Response interrupted (partial answer above)')) {
        throw new Error('Expected interrupted message on truncated SSE frame');
      }

      // Active step must be interrupted, NOT done
      await article.locator('button[aria-controls^="activity-panel-"]').click();
      if ((await article.locator('[data-step-status="interrupted"]').count()) === 0) {
        throw new Error('Expected interrupted step status on truncated SSE frame');
      }

      await page.unroute('**/api/chat/stream');
      await alert.getByRole('button', { name: /Try again/i }).click();
      await article.getByText('Recovered cleanly after truncated frame.').waitFor({ state: 'visible', timeout: 15000 });
      await article.getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });
    }`,
  ]);
  assert.equal(
    upstream.getChatCalls().length - callsBeforeTruncated,
    1,
    'Retry after truncated SSE frame must send exact 1 upstream request'
  );

  // Also test upstream 500 error -> single-request Retry recovery
  const callsBeforeError = upstream.getChatCalls().length;
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('Error recovery prompt');
      await input.press('Enter');

      const article = page.locator('main article').last();
      const alert = article.getByRole('alert');
      await alert.waitFor({ state: 'visible', timeout: 15000 });
      await alert.getByRole('button', { name: /Try again/i }).click();

      await article.getByText('Recovered after HTTP 500 error.').waitFor({ state: 'visible', timeout: 15000 });
      await article.getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });
    }`,
  ]);
  assert.equal(
    upstream.getChatCalls().length - callsBeforeError,
    2,
    'HTTP 500 failure + single Retry must equal 2 total upstream requests (1 failed + 1 retry)'
  );

  // 4. Manual rename race guard, Temporary chat guard, and Settings toggle OFF + privacy disclosure
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      await page.getByRole('button', { name: 'New chat', exact: true }).click();
      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('Manual rename race prompt');
      await input.press('Enter');

      const article = page.locator('main article').last();
      await article.getByText('Reply for manual rename test.').waitFor({ state: 'visible', timeout: 15000 });

      // Immediately rename thread in sidebar while delayed title response is still in flight (650ms delay)
      const threadRow = page.locator('aside section[aria-label="Chats"] li', { hasText: 'Manual rename race prompt' }).first();
      await threadRow.hover();
      await threadRow.getByRole('button', { name: /Rename Manual rename race prompt/i }).click();
      const renameInput = page.locator('aside section[aria-label="Chats"] input[type="text"]').first();
      await renameInput.fill('My Custom Manual Title');
      await renameInput.press('Enter');

      // Wait past the 900ms stale title response and verify manual title was NOT overwritten
      await page.waitForTimeout(1100);
      await page.getByRole('button', { name: 'My Custom Manual Title', exact: true }).waitFor({ state: 'visible', timeout: 5000 });
      if ((await page.getByRole('button', { name: 'Stale Delayed Title', exact: true }).count()) !== 0) {
        throw new Error('Delayed auto-title overwrote manual user title!');
      }
    }`,
  ]);

  const titleCountBeforeTempAndDisable = upstream.getTitleCalls().length;
  assert.equal(titleCountBeforeTempAndDisable, 3, 'Expected exactly 3 title calls so far (1 per persistent thread)');

  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      // Temporary chat: must NOT trigger /api/chat/title
      await page.getByRole('button', { name: 'Temporary chat' }).click();
      await page.getByText(/Temporary chat · Not saved to sidebar history/).waitFor({ state: 'visible', timeout: 5000 });
      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.fill('Temporary prompt');
      await input.press('Enter');
      await page.locator('main article').last().getByText('Temporary reply.').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('main article').last().getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });

      // Open Settings -> verify disclosure & switch off Automatic chat titles
      await page.getByRole('button', { name: 'Open workspace settings', exact: true }).click();
      await page.getByText(/conversation excerpt to the selected provider/i).waitFor({ state: 'visible', timeout: 5000 });
      const titleSwitch = page.getByRole('switch', { name: /Automatic chat titles/i });
      if ((await titleSwitch.getAttribute('aria-checked')) !== 'true') {
        throw new Error('Expected Automatic chat titles switch to default ON');
      }
      await titleSwitch.click();
      if ((await titleSwitch.getAttribute('aria-checked')) !== 'false') {
        throw new Error('Expected Automatic chat titles switch to toggle OFF');
      }

      await page.getByRole('button', { name: 'Back to chat' }).click();
      await page.getByRole('button', { name: 'New chat', exact: true }).click();
      const chatInput = page.getByRole('textbox', { name: 'Message input' });
      await chatInput.fill('Auto title disabled prompt');
      await chatInput.press('Enter');
      await page.locator('main article').last().getByText('Reply when auto-title disabled.').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('main article').last().getByRole('button', { name: 'Copy response' }).waitFor({ state: 'visible', timeout: 10000 });
    }`,
  ]);

  assert.equal(
    upstream.getTitleCalls().length,
    titleCountBeforeTempAndDisable,
    'Temporary chat and disabled auto-titles must trigger 0 additional /api/chat/title requests'
  );
  assert.equal(lunaQueue.length, 0, 'All scripted Luna turns should be consumed cleanly');
  assert.equal(geminiQueue.length, 0, 'All scripted Gemini turns should be consumed cleanly');

  // Reload a previously persisted in-flight answer: keep partial text as interrupted, no inline citation chips.
  await runPlaywrightCli(session, [
    'run-code',
    `async (page) => {
      const key = 'luma_workspace_threads_v2';
      await page.evaluate((storageKey) => {
        const time = Date.now();
        const threads = JSON.parse(localStorage.getItem(storageKey) || '[]');
        threads.unshift({
          id: 'synthetic-reload-stream',
          title: 'Saved interrupted fixture',
          createdAt: time,
          updatedAt: time,
          pinned: false,
          messages: [
            { id: 'reload-ask', role: 'user', content: 'Synthetic reload prompt', createdAt: time },
            {
              id: 'reload-answer',
              role: 'assistant',
              content: 'Preserved partial answer.',
              createdAt: time,
              streamStatus: 'streaming',
              thinking: 'SYNTHETIC_LEGACY_THOUGHT',
              activitySteps: [{ id: 'write', kind: 'write', label: 'Writing answer', status: 'running' }],
              references: [{ id: 'reload-source', index: 1, title: 'Synthetic recovery source', url: 'https://example.com/reload', domain: 'example.com' }],
              citationSupports: [{ id: 'reload-support', text: 'Preserved partial answer.', sourceIds: ['reload-source'] }],
            },
          ],
        });
        localStorage.setItem(storageKey, JSON.stringify(threads));
      }, key);
      await page.reload();
      await page.getByRole('button', { name: 'Saved interrupted fixture', exact: true }).click();
      const article = page.locator('main article').last();
      await article.getByText('Preserved partial answer.', { exact: true }).waitFor({ state: 'visible' });
      const alert = article.getByRole('alert');
      await alert.getByText('Response interrupted (partial answer above)').waitFor({ state: 'visible' });
      await alert.getByRole('button', { name: /Try again/i }).waitFor({ state: 'visible' });
      if (await article.locator('.luma-prose button[data-source-id]').count()) {
        throw new Error('Reloaded partial response unexpectedly shows an inline citation');
      }
      const saved = await page.evaluate(
        (storageKey) =>
          JSON.parse(localStorage.getItem(storageKey) || '[]').find((thread) => thread.id === 'synthetic-reload-stream').messages[1],
        key
      );
      if (
        saved.streamStatus !== 'interrupted' ||
        saved.thinking !== undefined ||
        saved.citationSupports !== undefined ||
        saved.activitySteps[0].status !== 'interrupted' ||
        saved.references[0].id !== 'reload-source'
      ) {
        throw new Error('Restored partial chat must be sanitized and preserve the generic Sources list');
      }
    }`,
  ]);

  // Verify zero browser console errors
  const consoleOutput = await runPlaywrightCli(session, ['console', 'error']);
  assert.match(consoleOutput, /Errors: 0/, `Unexpected browser console errors:\n${consoleOutput}`);
});

test('Studio comments remain actionable until the originating revision succeeds', async (t) => {
  const upstream = await startDualFakeUpstream({ lunaQueue: [], geminiQueue: [], titleQueue: [] });
  const appServer = await startBunElysiaServer(upstream.lunaBaseUrl, upstream.origin);
  const session = `luma-studio-comments-${process.pid}`;
  t.after(async () => {
    try { await runPlaywrightCli(session, ['close']); } catch { /* Already closed. */ }
    await appServer.close();
    await upstream.close();
  });
  await runPlaywrightCli(session, ['open', '--browser=chromium', appServer.origin]);
  await runPlaywrightCli(session, ['resize', '1440', '900']);
  await runPlaywrightCli(session, ['run-code', `async (page) => {
    const key = 'luma_workspace_threads_v2';
    await page.evaluate((key) => {
      const now = Date.now();
      const makeThread = (id, title, messages) => ({ id, title, messages, createdAt: now, updatedAt: now, pinned: false });
      localStorage.setItem(key, JSON.stringify([
        makeThread('studio-origin', 'Studio origin fixture', [{
          id: 'studio-document-message', role: 'assistant', content: 'Original fixture', createdAt: now,
          artifact: {
            id: 'studio-original-doc', type: 'document', title: 'Original document', subtitle: '',
            category: 'Fixture', content: 'Original body text', updatedAt: now,
            comments: ['A', 'B'].map((id) => ({ id, body: 'Fixture comment ' + id, targetLabel: 'Document', createdAt: now })),
          },
        }]),
        makeThread('studio-other', 'Unrelated chat fixture', [
          { id: 'other-prompt', role: 'user', content: 'A normal editable message.', createdAt: now },
          { id: 'other-answer', role: 'assistant', content: 'Unchanged other chat.', createdAt: now },
        ]),
      ]));
      localStorage.setItem('luma_long_chat_seeded_v2', '1');
      localStorage.setItem('luma_sidebar_mode_v1', 'expanded');
    }, key);
    await page.reload();
    const origin = page.getByRole('button', { name: 'Studio origin fixture', exact: true });
    const openOriginal = page.getByRole('button', { name: 'Open Original document in studio', exact: true });
    await origin.click();
    await openOriginal.click();
    const studio = page.getByRole('region', { name: 'Document Studio' });
    const send = (n) => studio.getByRole('button', { name: 'Send all (' + n + ')', exact: true });
    const persisted = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
    const requests = [];
    const payloads = [];
    await page.route('**/api/tools/document', (route) => new Promise((resolve, reject) => {
      payloads.push(route.request().postDataJSON());
      requests.push((response) => route.fulfill(response).then(resolve, reject));
    }));
    const waitRequest = async (n) => {
      for (let i = 0; i < 100 && requests.length < n; i++) await new Promise((resolve) => setTimeout(resolve, 20));
      if (requests.length !== n) throw new Error('Expected exactly ' + n + ' synthetic document requests');
    };
    const revision = (title) => ({ status: 200, json: { title, summary: 'Synthetic revision saved.', subtitle: '', category: 'Fixture', content: 'Revised body text' } });

    await send(2).click();
    await waitRequest(1);
    await studio.getByText('Fixture comment A', { exact: true }).waitFor();
    await studio.getByText('Fixture comment B', { exact: true }).waitFor();
    await requests[0]({ status: 502, json: { error: 'Synthetic revision failed' } });
    await send(2).waitFor();
    const failed = (await persisted()).find((x) => x.id === 'studio-origin');
    if (failed.messages.filter((m) => m.artifact).length !== 1 || failed.messages[0].artifact.comments.some((c) => c.resolved)) {
      throw new Error('A failed revision must not close comments or create another artifact');
    }

    await studio.getByRole('button', { name: 'Close Document Studio', exact: true }).click();
    const studioPrompts = page.locator('[data-message-turn="user"]');
    await studioPrompts.first().waitFor();
    if (await studioPrompts.getByRole('button', { name: 'Edit message', exact: true }).count()) {
      throw new Error('Failed Studio requests must not expose generic chat editing');
    }
    const failedBubble = page.getByRole('alert').filter({ hasText: 'Could not complete response' }).last();
    if (await failedBubble.getByRole('button', { name: 'Try again', exact: true }).count()) {
      throw new Error('Studio failure must not offer generic regenerate');
    }
    await failedBubble.getByRole('button', { name: 'Open Studio to retry', exact: true }).click();
    await studio.getByRole('heading', { name: 'Original document', exact: true }).waitFor();
    if (requests.length !== 1) throw new Error('Opening Studio must not send a provider request');
    await send(2).click();
    await waitRequest(2);
    if (payloads[1].existingContent !== 'Original body text' ||
        !payloads[1].refinementInstruction?.includes('Fixture comment A') ||
        !payloads[1].refinementInstruction?.includes('Fixture comment B')) {
      throw new Error('Studio retry must send the source body and both submitted comments');
    }
    await studio.getByRole('button', { name: 'Add comment to document', exact: true }).click();
    await studio.getByPlaceholder('Write what you\\'d like changed here...').fill('Fixture comment C');
    await studio.getByRole('button', { name: 'Add', exact: true }).click();
    await studio.getByText('Fixture comment C', { exact: true }).waitFor();
    await requests[1](revision('First revised document'));
    await studio.getByRole('heading', { name: 'First revised document', exact: true }).waitFor();
    const saved = (await persisted()).find((x) => x.id === 'studio-origin');
    const comments = saved.messages[0].artifact.comments;
    if (saved.messages.filter((m) => m.artifact).length !== 2 || comments.length !== 3 ||
        comments.filter((c) => c.resolved).map((c) => c.id).join(',') !== 'A,B' ||
        comments.find((c) => !c.resolved)?.body !== 'Fixture comment C') {
      throw new Error('Successful retry must save one revision and resolve only the submitted comments');
    }

    await openOriginal.click();
    const beforeSwitch = (await persisted()).find((x) => x.id === 'studio-other');
    await send(1).click();
    await waitRequest(3);
    await page.getByRole('button', { name: 'Unrelated chat fixture', exact: true }).click();
    await requests[2](revision('Background revised document'));
    await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).find((x) => x.id === 'studio-origin')
      .messages.some((m) => m.artifact?.title === 'Background revised document'), key);
    if (await studio.count() || JSON.stringify(beforeSwitch) !== JSON.stringify((await persisted()).find((x) => x.id === 'studio-other'))) {
      throw new Error('Background revision must not reopen Studio or change the unrelated chat');
    }
    await origin.click();
    await openOriginal.click();
    await studio.getByText('Fixture comment C', { exact: true }).waitFor({ state: 'hidden' });
    await page.reload();
    await origin.click();
    for (const title of ['First revised document', 'Background revised document']) {
      const open = page.getByRole('button', { name: 'Open ' + title + ' in studio', exact: true });
      await open.waitFor();
      const revision = page.locator('main article').filter({ has: open });
      if (await revision.count() !== 1 || await revision.getByRole('button', { name: 'Regenerate response', exact: true }).count()) {
        throw new Error('A saved Studio revision must not expose generic regenerate');
      }
    }
    if (await studioPrompts.count() !== 3 ||
        await studioPrompts.getByRole('button', { name: 'Edit message', exact: true }).count()) {
      throw new Error('Persisted Studio requests and revisions must not expose generic edit or regenerate');
    }
    await page.getByRole('button', { name: 'Unrelated chat fixture', exact: true }).click();
    await page.getByRole('button', { name: 'Edit message', exact: true }).click();
    await page.getByRole('textbox', { name: 'Edit message' }).waitFor();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  }`]);
});
