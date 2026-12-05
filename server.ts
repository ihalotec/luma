import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createElysiaApp, startElysiaServer } from './src/server/elysiaApp';
import { createExpressApp, startExpressServer } from './src/server/expressApp';
import { extractHtmlToolPayload } from './src/server/providers';
import type {
  CreateAppOptions,
  GeminiStreamChunkLike,
  SelectedModelId,
} from './src/server/types';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const PORT = Number(process.env.PORT || 3000);

export type { CreateAppOptions, GeminiStreamChunkLike, SelectedModelId };
export {
  createElysiaApp,
  createExpressApp,
  createExpressApp as createApp,
  extractHtmlToolPayload,
  startElysiaServer,
  startExpressServer,
};

async function startServer() {
  const isBunRuntime = typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined';
  if (isBunRuntime && process.env.LUMA_ADAPTER !== 'express') {
    await startElysiaServer({ port: PORT, host: '0.0.0.0' });
    return;
  }
  await startExpressServer({ port: PORT, host: '0.0.0.0' });
}

const isDirectRun =
  (typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined' &&
    Boolean((import.meta as { main?: boolean }).main)) ||
  (Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename));

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
