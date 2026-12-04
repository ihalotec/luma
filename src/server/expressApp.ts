import express from 'express';
import fs from 'fs';
import path from 'path';
import {
  handleChatTitle,
  handleDocumentTool,
  handleHealth,
  handleHtmlTool,
  handleModels,
  handleSlidesTool,
  handleVisualTool,
  prepareChatStream,
} from './handlers';
import { LOCKED_MODEL } from './providers';
import { formatSseFrame } from './sse';
import type { CreateAppOptions } from './types';

export function createExpressApp(options?: CreateAppOptions) {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    const result = handleHealth(options);
    res.status(result.status).json(result.json);
  });

  app.get('/api/models', async (_req, res) => {
    const result = await handleModels(options);
    res.status(result.status).json(result.json);
  });

  app.post('/api/chat/stream', async (req, res) => {
    const prepared = prepareChatStream(req.body, options);
    if (!prepared.ok) {
      res.status(prepared.status).json({ error: prepared.error });
      return;
    }

    let disconnected = false;
    const abortListeners = new Set<() => void>();
    // Use res.on('close') (not req.on('close')): in Node.js 18+, req emits 'close'
    // as soon as express.json() finishes reading the POST body.
    res.on('close', () => {
      if (!res.writableEnded) {
        disconnected = true;
        for (const listener of abortListeners) {
          listener();
        }
      }
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    await prepared.runStream({
      send: (payload) => {
        if (!res.writableEnded && !disconnected) {
          res.write(formatSseFrame(payload));
        }
      },
      end: () => {
        if (!res.writableEnded) {
          res.end();
        }
      },
      isClosed: () => disconnected || res.writableEnded,
      onAbort: (cb) => {
        abortListeners.add(cb);
        return () => {
          abortListeners.delete(cb);
        };
      },
    });
  });

  app.post('/api/chat/title', async (req, res) => {
    const result = await handleChatTitle(req.body, options);
    res.status(result.status).json(result.json);
  });

  app.post('/api/tools/document', async (req, res) => {
    const result = await handleDocumentTool(req.body, options);
    res.status(result.status).json(result.json);
  });

  app.post('/api/tools/slides', async (req, res) => {
    const result = await handleSlidesTool(req.body, options);
    res.status(result.status).json(result.json);
  });

  app.post('/api/tools/visual', async (req, res) => {
    const result = await handleVisualTool(req.body, options);
    res.status(result.status).json(result.json);
  });

  app.post('/api/tools/html', async (req, res) => {
    const result = await handleHtmlTool(req.body, options);
    res.status(result.status).json(result.json);
  });

  // Never let unknown /api/* requests fall through to SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  return app;
}

export async function startExpressServer(options?: {
  port?: number;
  host?: string;
  appOptions?: CreateAppOptions;
}) {
  const port = options?.port ?? Number(process.env.PORT || 3000);
  const host = options?.host ?? '0.0.0.0';
  const app = createExpressApp(options?.appOptions);
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(path.join(distPath, 'index.html'))) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      plugins: [
        {
          name: 'disable-hmr-client-ws',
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
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app.listen(port, host, () => {
    console.log(`Luma Express fallback server listening on http://${host}:${port} (model: ${LOCKED_MODEL})`);
  });
}
