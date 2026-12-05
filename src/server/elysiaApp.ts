import { Elysia, ParseError } from 'elysia';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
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
import { LOCKED_MODEL, SSE_IDLE_TIMEOUT_SECONDS } from './providers';
import { formatSseFrame } from './sse';
import type { CreateAppOptions } from './types';

const STATIC_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8',
};

function getStaticContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return STATIC_MIME_TYPES[ext] || 'application/octet-stream';
}

export function createElysiaApp(options?: CreateAppOptions) {
  return new Elysia({
    serve: {
      maxRequestBodySize: 16 * 1024 * 1024,
      idleTimeout: SSE_IDLE_TIMEOUT_SECONDS,
    },
  })
    .onError(ParseError, ({ set }) => {
      set.status = 400;
      return { error: 'Invalid JSON request body.' };
    })
    .get('/api/health', () => {
      const result = handleHealth(options);
      return Response.json(result.json, { status: result.status });
    })
    .get('/api/models', async () => {
      const result = await handleModels(options);
      return Response.json(result.json, { status: result.status });
    })
    .post('/api/chat/stream', ({ body, request, set }) => {
      const prepared = prepareChatStream(body, options);
      if (!prepared.ok) {
        set.status = prepared.status;
        return { error: prepared.error };
      }

      const encoder = new TextEncoder();
      const abortListeners = new Set<() => void>();
      let closed = false;

      const triggerAbort = () => {
        if (closed) return;
        closed = true;
        for (const listener of abortListeners) {
          try {
            listener();
          } catch {
            // Ignore listener cleanup errors
          }
        }
      };

      const onSignalAbort = () => triggerAbort();
      request.signal.addEventListener('abort', onSignalAbort, { once: true });

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const safeEnd = () => {
            if (!closed) {
              closed = true;
              try {
                controller.close();
              } catch {
                // Stream controller already closed
              }
            }
            request.signal.removeEventListener('abort', onSignalAbort);
          };

          void prepared
            .runStream({
              send: (payload) => {
                if (closed || request.signal.aborted) return;
                try {
                  controller.enqueue(encoder.encode(formatSseFrame(payload)));
                } catch {
                  triggerAbort();
                }
              },
              end: safeEnd,
              isClosed: () => closed || request.signal.aborted,
              onAbort: (cb) => {
                abortListeners.add(cb);
                return () => {
                  abortListeners.delete(cb);
                };
              },
            })
            .catch(() => {
              safeEnd();
            });
        },
        cancel() {
          triggerAbort();
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    })
    .post('/api/chat/title', async ({ body }) => {
      const result = await handleChatTitle(body, options);
      return Response.json(result.json, { status: result.status });
    })
    .post('/api/tools/document', async ({ body }) => {
      const result = await handleDocumentTool(body, options);
      return Response.json(result.json, { status: result.status });
    })
    .post('/api/tools/slides', async ({ body }) => {
      const result = await handleSlidesTool(body, options);
      return Response.json(result.json, { status: result.status });
    })
    .post('/api/tools/visual', async ({ body }) => {
      const result = await handleVisualTool(body, options);
      return Response.json(result.json, { status: result.status });
    })
    .post('/api/tools/html', async ({ body }) => {
      const result = await handleHtmlTool(body, options);
      return Response.json(result.json, { status: result.status });
    })
    // Never let unknown /api/* requests fall through to SPA index.html
    .all('/api', ({ set }) => {
      set.status = 404;
      return { error: 'API route not found.' };
    })
    .all('/api/*', ({ set }) => {
      set.status = 404;
      return { error: 'API route not found.' };
    });
}

export interface StartedElysiaServer {
  origin: string;
  port: number;
  close: () => Promise<void>;
}

export async function startElysiaServer(config?: {
  port?: number;
  host?: string;
  appOptions?: CreateAppOptions;
  distDir?: string;
  preferStaticDist?: boolean;
  quiet?: boolean;
}): Promise<StartedElysiaServer> {
  const port = config?.port ?? Number(process.env.PORT || 3000);
  const host = config?.host ?? '0.0.0.0';
  const distPath = path.resolve(config?.distDir ?? path.resolve(process.cwd(), 'dist'));
  const indexHtmlPath = path.join(distPath, 'index.html');
  const isProd = process.env.NODE_ENV === 'production';
  const useStaticDist =
    (isProd || config?.preferStaticDist === true) && fs.existsSync(indexHtmlPath);

  const app = createElysiaApp(config?.appOptions);

  let cleanupFrontend: (() => Promise<void>) | null = null;

  if (!useStaticDist) {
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

    const viteBridgeServer = http.createServer(vite.middlewares);
    await new Promise<void>((resolve, reject) => {
      viteBridgeServer.once('error', reject);
      viteBridgeServer.listen(0, '127.0.0.1', () => resolve());
    });
    const bridgeAddress = viteBridgeServer.address();
    if (!bridgeAddress || typeof bridgeAddress === 'string') {
      viteBridgeServer.close();
      await vite.close();
      throw new Error('Failed to bind internal Vite dev bridge server.');
    }
    const viteOrigin = `http://127.0.0.1:${bridgeAddress.port}`;

    app.all('/*', async ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return Response.json({ error: 'API route not found.' }, { status: 404 });
      }
      const headers = new Headers(request.headers);
      headers.delete('host');
      headers.set('accept-encoding', 'identity');

      const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
      const upstreamRes = await fetch(`${viteOrigin}${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        body: hasBody ? request.body : undefined,
        redirect: 'manual',
      });

      const responseHeaders = new Headers(upstreamRes.headers);
      responseHeaders.delete('content-encoding');
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: responseHeaders,
      });
    });

    cleanupFrontend = async () => {
      await new Promise<void>((resolve) => viteBridgeServer.close(() => resolve()));
      await vite.close();
    };
  } else {
    app.all('/*', async ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return Response.json({ error: 'API route not found.' }, { status: 404 });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return Response.json({ error: 'Not found.' }, { status: 404 });
      }

      const decoded = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const candidatePath = path.resolve(distPath, decoded);
      const isInsideDist =
        candidatePath === distPath || candidatePath.startsWith(distPath + path.sep);

      let targetFile = indexHtmlPath;
      if (isInsideDist && decoded.length > 0 && fs.existsSync(candidatePath)) {
        const stat = fs.statSync(candidatePath);
        if (stat.isFile()) {
          targetFile = candidatePath;
        }
      }

      const content = await fs.promises.readFile(targetFile);
      return new Response(request.method === 'HEAD' ? null : content, {
        status: 200,
        headers: {
          'Content-Type': getStaticContentType(targetFile),
        },
      });
    });
  }

  app.listen({ port, hostname: host });
  const boundPort = app.server?.port ?? port;
  const displayHost = host === '0.0.0.0' ? '127.0.0.1' : host;

  if (!config?.quiet) {
    console.log(
      `Luma Elysia 2 server listening on http://${host}:${boundPort} (model: ${LOCKED_MODEL})`
    );
  }

  return {
    origin: `http://${displayHost}:${boundPort}`,
    port: boundPort,
    close: async () => {
      await app.stop(true);
      if (cleanupFrontend) {
        await cleanupFrontend();
      }
    },
  };
}
