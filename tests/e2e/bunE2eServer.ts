import { startElysiaServer } from '../../src/server/elysiaApp';
import type { GeminiStreamChunkLike } from '../../src/server/types';

const upstreamBaseUrl = process.env.LUMA_E2E_LUNA_BASE_URL || '';
const geminiOrigin = process.env.LUMA_E2E_GEMINI_ORIGIN || '';

if (!upstreamBaseUrl || !geminiOrigin) {
  console.error('Missing LUMA_E2E_LUNA_BASE_URL or LUMA_E2E_GEMINI_ORIGIN');
  process.exit(1);
}

const server = await startElysiaServer({
  port: 0,
  host: '127.0.0.1',
  preferStaticDist: true,
  quiet: true,
  appOptions: {
    upstreamBaseUrl,
    apiKey: 'synthetic-e2e-luna-key',
    geminiApiKey: 'synthetic-e2e-gemini-key',
    geminiStreamOverride: async function* ({ model, contents, useWebSearch, thinkingLevel, abortSignal }) {
      const response = await fetch(`${geminiOrigin}/gemini/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: abortSignal,
        body: JSON.stringify({ model, contents, useWebSearch, thinkingLevel }),
      });
      if (!response.ok || !response.body) {
        const msg = await response.text().catch(() => `HTTP ${response.status}`);
        throw new Error(msg || `Synthetic Gemini upstream failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        while (true) {
          if (abortSignal?.aborted) break;
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let newlineIdx = buffer.indexOf('\n');
          while (newlineIdx !== -1) {
            const line = buffer.slice(0, newlineIdx).trim();
            buffer = buffer.slice(newlineIdx + 1);
            if (line) {
              yield JSON.parse(line) as GeminiStreamChunkLike;
            }
            newlineIdx = buffer.indexOf('\n');
          }
        }
        const tail = (buffer + decoder.decode()).trim();
        if (tail) {
          yield JSON.parse(tail) as GeminiStreamChunkLike;
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    },
    geminiCompletionOverride: async ({ model, systemInstruction, parts }) => {
      const response = await fetch(`${geminiOrigin}/gemini/title`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, systemInstruction, parts }),
      });
      const data = (await response.json()) as { title?: string };
      return data.title ?? 'Gemini Auto Topic';
    },
  },
});

process.stdout.write(`READY ${server.origin}\n`);

const shutdown = async () => {
  await server.close().catch(() => {});
  process.exit(0);
};

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
