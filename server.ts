import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { sanitizeSvgMarkup } from './src/utils/svgSanitizer';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_MODEL = 'gemini-4-hydrogen';
const INSTANT_MODEL = 'gemini-3.1-flash-lite';

function resolveChatModelConfig(reasoningMode?: string): {
  model: string;
  thinkingLevel: ThinkingLevel;
} {
  if (reasoningMode === 'instant') {
    return { model: INSTANT_MODEL, thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (reasoningMode === 'deep') {
    return { model: DEFAULT_MODEL, thinkingLevel: ThinkingLevel.HIGH };
  }
  return { model: DEFAULT_MODEL, thinkingLevel: ThinkingLevel.LOW };
}

function sanitizeGeneratedHtml(rawHtml: string): string {
  const trimmed = rawHtml.trim();
  const stripped = trimmed
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '');

  if (!stripped) {
    return '<!doctype html><html lang="en"><body><p>Empty HTML document.</p></body></html>';
  }
  if (!/<html[\s>]/i.test(stripped)) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head><body>${stripped}</body></html>`;
  }
  return stripped;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Add your API key in Settings > Secrets to enable live AI responses.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatApiError(err: unknown): { status: number; message: string } {
  const status =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: number }).statusCode) || 500
      : typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status) || 500
        : 500;

  const rawMsg = err instanceof Error ? err.message : 'Unexpected server error.';

  if (status === 403 || rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key was rejected. Please verify your key in Settings > Secrets.',
    };
  }
  if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Rate limit reached. Please wait a moment and try again.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMsg,
  };
}

interface IncomingAttachment {
  name?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: IncomingAttachment[];
}

function buildPartsFromMessage(
  msg: IncomingMessage
): Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> {
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (Array.isArray(msg.attachments)) {
    for (const att of msg.attachments.slice(0, 4)) {
      const mime = typeof att.mimeType === 'string' ? att.mimeType : '';
      if (!ALLOWED_MIME_TYPES.has(mime)) continue;

      if (att.textContent && typeof att.textContent === 'string') {
        const safeText = att.textContent.slice(0, 40000);
        parts.push({
          text: `[Attached file: ${String(att.name || 'document').slice(0, 120)}]\n${safeText}`,
        });
      } else if (att.base64Data && typeof att.base64Data === 'string') {
        if (att.base64Data.length <= 14_000_000) {
          parts.push({
            inlineData: {
              mimeType: mime,
              data: att.base64Data,
            },
          });
        }
      }
    }
  }

  const trimmedText = typeof msg.content === 'string' ? msg.content.trim().slice(0, 32000) : '';
  if (trimmedText) {
    parts.push({ text: trimmedText });
  } else if (parts.length > 0) {
    parts.push({ text: 'Please analyze the attached file(s) and summarize the key information.' });
  }

  return parts;
}

function buildSystemInstruction(responseTone?: string, customInstructions?: string): string {
  const toneGuide =
    responseTone === 'concise'
      ? 'Keep answers crisp, direct, and scannable with short paragraphs and concise bullet points.'
      : responseTone === 'detailed'
        ? 'Provide thorough, well-structured answers with examples, reasoning, and clear headings when helpful.'
        : 'Be clear, practical, and naturally conversational. Use clean Markdown headings, tables, or lists only when they genuinely improve clarity.';

  const custom =
    typeof customInstructions === 'string' && customInstructions.trim().length > 0
      ? `\n\nUser preferences:\n${customInstructions.trim().slice(0, 1200)}`
      : '';

  const richUiGuide = `
When visual structure genuinely improves clarity (such as benchmarks, architecture flows, UI layouts, trade-off decisions, or KPI summaries), you may embed compact valid JSON inside one of these fenced code blocks:
- \`\`\`chart-bar\`\`\` — Horizontal bar benchmark: {"title":"...","subtitle":"...","unit":"ms","items":[{"label":"...","value":136,"highlight":true,"note":"..."}],"sourceLabel":"...","footnote":"..."}
- \`\`\`chart-multi\`\`\` — Multi-metric comparison: {"title":"...","subtitle":"...","maxValue":5,"series":[{"key":"speed","label":"Speed","color":"teal"},{"key":"rigor","label":"Rigor","color":"indigo"}],"rows":[{"label":"Option A","values":{"speed":5,"rigor":3}}]}
- \`\`\`decision-matrix\`\`\` — Interactive weighted trade-off matrix: {"title":"Interactive decision matrix","subtitle":"...","maxScore":10,"options":["Option A","Option B"],"criteria":[{"id":"c1","label":"Performance","weight":30,"scores":{"Option A":9,"Option B":7}}]}
- \`\`\`diagram\`\`\` — Clickable multi-phase architecture/flow diagram: {"title":"...","phases":[{"title":"Phase 1 — ...","layout":"row"|"stack"|"branch","nodes":[{"id":"n1","label":"...","sublabel":"...","variant":"default"|"highlight"|"dashed","detail":"..."}],"footerNode":{"id":"f1","label":"...","variant":"dashed","detail":"..."},"caption":"..."}]}
- \`\`\`wireframe\`\`\` — Clickable UI wireframe: {"title":"...","device":"desktop"|"mobile","regions":[{"id":"r1","label":"Header","role":"header"|"sidebar"|"metric"|"chart"|"list"|"cta"|"panel","value":"...","span":"full"|"half"|"third","detail":"..."}]}
- \`\`\`stats\`\`\` — KPI metric strip: {"title":"...","items":[{"label":"...","value":"21 dB","delta":"-38% noise","trend":"up"|"down"|"neutral"}]}
Only use valid JSON inside these blocks (no comments or trailing commas) and pair them with concise prose.`;

  return `You are Luma, a calm, capable everyday AI assistant. Help the user with general questions, photo and document analysis, writing, brainstorming, and practical problem-solving.\n\nStyle guideline: ${toneGuide}\n${richUiGuide}${custom}`;
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      model: DEFAULT_MODEL,
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  // Streaming chat endpoint (supports multimodal attachments, expandable thinking summaries, and Google Search references)
  app.post('/api/chat/stream', async (req, res) => {
    const { messages, reasoningMode, responseTone, customInstructions, useWebSearch } = req.body ?? {};

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    const recentMessages = (messages as IncomingMessage[]).slice(-24);
    const contents = recentMessages
      .map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: buildPartsFromMessage(msg),
      }))
      .filter((entry) => entry.parts.length > 0);

    if (contents.length === 0) {
      res.status(400).json({ error: 'Message content cannot be empty.' });
      return;
    }

    let ai: GoogleGenAI;
    try {
      ai = getAiClient();
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const { model, thinkingLevel } = resolveChatModelConfig(reasoningMode);
    const includeThoughts = reasoningMode !== 'instant';
    const enableSearch = useWebSearch !== false;

    const seenQueries = new Set<string>();
    const refByUrl = new Map<
      string,
      { id: string; index: number; title: string; url: string; domain: string; snippet?: string }
    >();

    let thoughtStartMs: number | null = null;
    let thoughtFinishedSent = false;

    try {
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction: buildSystemInstruction(responseTone, customInstructions),
          thinkingConfig: includeThoughts
            ? { thinkingLevel, includeThoughts: true }
            : { thinkingLevel },
          tools: enableSearch ? [{ googleSearch: {} }] : undefined,
        },
      });

      for await (const chunk of stream) {
        if (res.writableEnded) break;

        const candidate = chunk.candidates?.[0];
        const parts = candidate?.content?.parts;

        if (Array.isArray(parts) && parts.length > 0) {
          for (const rawPart of parts) {
            const part = rawPart as { thought?: boolean; text?: string };
            if (!part.text) continue;

            if (part.thought) {
              if (thoughtStartMs === null) thoughtStartMs = Date.now();
              res.write(`data: ${JSON.stringify({ thoughtDelta: part.text })}\n\n`);
            } else {
              if (thoughtStartMs !== null && !thoughtFinishedSent) {
                thoughtFinishedSent = true;
                res.write(
                  `data: ${JSON.stringify({ thinkingDurationMs: Math.max(300, Date.now() - thoughtStartMs) })}\n\n`
                );
              }
              res.write(`data: ${JSON.stringify({ delta: part.text })}\n\n`);
            }
          }
        } else if (chunk.text) {
          if (thoughtStartMs !== null && !thoughtFinishedSent) {
            thoughtFinishedSent = true;
            res.write(
              `data: ${JSON.stringify({ thinkingDurationMs: Math.max(300, Date.now() - thoughtStartMs) })}\n\n`
            );
          }
          res.write(`data: ${JSON.stringify({ delta: chunk.text })}\n\n`);
        }

        // Extract Google Search grounding queries & references
        const grounding = candidate?.groundingMetadata as
          | {
              webSearchQueries?: string[];
              groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
              groundingSupports?: Array<{
                segment?: { text?: string };
                groundingChunkIndices?: number[];
              }>;
            }
          | undefined;

        if (grounding) {
          if (Array.isArray(grounding.webSearchQueries) && grounding.webSearchQueries.length > 0) {
            let addedQuery = false;
            for (const q of grounding.webSearchQueries) {
              const cleaned = typeof q === 'string' ? q.trim().slice(0, 160) : '';
              if (cleaned && !seenQueries.has(cleaned)) {
                seenQueries.add(cleaned);
                addedQuery = true;
              }
            }
            if (addedQuery) {
              res.write(`data: ${JSON.stringify({ searchQueries: Array.from(seenQueries) })}\n\n`);
            }
          }

          if (Array.isArray(grounding.groundingChunks) && grounding.groundingChunks.length > 0) {
            // Map chunk index -> first supporting snippet text if provided
            const snippetByChunkIdx = new Map<number, string>();
            if (Array.isArray(grounding.groundingSupports)) {
              for (const sup of grounding.groundingSupports) {
                const text = sup.segment?.text?.trim();
                if (!text || !Array.isArray(sup.groundingChunkIndices)) continue;
                for (const idx of sup.groundingChunkIndices) {
                  if (!snippetByChunkIdx.has(idx)) {
                    snippetByChunkIdx.set(idx, text.slice(0, 180));
                  }
                }
              }
            }

            let addedRef = false;
            grounding.groundingChunks.forEach((gc, chunkIdx) => {
              const rawUri = gc.web?.uri?.trim();
              if (!rawUri) return;
              try {
                const parsedUrl = new URL(rawUri);
                if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') return;
                const safeUrl = parsedUrl.toString();
                if (refByUrl.has(safeUrl)) return;

                const domain = parsedUrl.hostname.replace(/^www\./, '');
                const title = (gc.web?.title?.trim() || domain).slice(0, 140);
                const nextIndex = refByUrl.size + 1;
                refByUrl.set(safeUrl, {
                  id: `ref-${nextIndex}`,
                  index: nextIndex,
                  title,
                  url: safeUrl,
                  domain,
                  snippet: snippetByChunkIdx.get(chunkIdx),
                });
                addedRef = true;
              } catch {
                // Skip invalid URLs
              }
            });

            if (addedRef) {
              res.write(`data: ${JSON.stringify({ references: Array.from(refByUrl.values()) })}\n\n`);
            }
          }
        }
      }

      if (thoughtStartMs !== null && !thoughtFinishedSent && !res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({ thinkingDurationMs: Math.max(300, Date.now() - thoughtStartMs) })}\n\n`
        );
      }

      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
      }
    } catch (err) {
      const formatted = formatApiError(err);
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
        res.end();
      }
    }
  });

  // Structured Document Studio generator / refiner
  app.post('/api/tools/document', async (req, res) => {
    const { prompt, existingContent, refinementInstruction, attachments } = req.body ?? {};
    const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';

    if (!promptText && !refinementInstruction) {
      res.status(400).json({ error: 'Please describe the document you want to draft or refine.' });
      return;
    }

    try {
      const ai = getAiClient();
      const userParts = buildPartsFromMessage({
        role: 'user',
        content: existingContent
          ? `Refine the following document according to this instruction:\n${String(refinementInstruction || promptText).slice(0, 4000)}\n\nExisting document:\n${String(existingContent).slice(0, 24000)}`
          : `Write a complete, polished, publication-ready document for the following request:\n${promptText}`,
        attachments: Array.isArray(attachments) ? attachments : [],
      });

      const response = await ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents: [{ role: 'user', parts: userParts }],
        config: {
          systemInstruction:
            'You are an expert editor and document writer. Return clean, well-structured Markdown prose with clear ## section headings, concise paragraphs, bullet points or tables where useful, and zero filler.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Clear document title' },
              subtitle: { type: Type.STRING, description: 'Short 1-line subtitle or metadata line' },
              category: {
                type: Type.STRING,
                description: 'Short document type such as Brief, Memo, Report, Guide, or Proposal',
              },
              summary: {
                type: Type.STRING,
                description: 'One concise sentence summarizing the document or what changed',
              },
              content: {
                type: Type.STRING,
                description: 'Full document body in clean Markdown (do not repeat the main title as H1)',
              },
            },
            required: ['title', 'subtitle', 'category', 'summary', 'content'],
          },
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        title: String(parsed.title || 'Untitled Document').slice(0, 160),
        subtitle: String(parsed.subtitle || '').slice(0, 220),
        category: String(parsed.category || 'Document').slice(0, 40),
        summary: String(parsed.summary || 'Your document is ready in Doc Studio.'),
        content: String(parsed.content || ''),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Structured Presentation / PPT Deck Designer & Refiner
  app.post('/api/tools/slides', async (req, res) => {
    const { prompt, slideCount, theme, attachments, existingSlides, refinementInstruction } =
      req.body ?? {};
    const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';
    const targetSlides = Math.min(10, Math.max(4, Number(slideCount) || 6));

    if (!promptText && !refinementInstruction) {
      res.status(400).json({ error: 'Please describe the presentation topic.' });
      return;
    }

    try {
      const ai = getAiClient();
      const requestBody =
        existingSlides && refinementInstruction
          ? `Revise the following presentation deck to address every review comment cleanly while keeping strong visual variety:\n\nReview comments:\n${String(refinementInstruction).slice(0, 4000)}\n\nCurrent slides JSON:\n${JSON.stringify(existingSlides).slice(0, 24000)}`
          : `Design a crisp, executive-ready ${targetSlides}-slide presentation deck about:\n${promptText}`;

      const userParts = buildPartsFromMessage({
        role: 'user',
        content: requestBody,
        attachments: Array.isArray(attachments) ? attachments : [],
      });

      const response = await ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents: [{ role: 'user', parts: userParts }],
        config: {
          systemInstruction:
            'You are a presentation designer. Create clear, scannable slides with strong headlines, short punchy bullets (max 4 per slide, <= 16 words each), and varied layouts: start with "title", mix "bullets", "metrics", "two-column", and "quote", and end with "closing". Include concise speaker notes for each slide.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              summary: { type: Type.STRING, description: 'One concise sentence for the chat feed' },
              suggestedTheme: {
                type: Type.STRING,
                description: 'One of: editorial, executive, minimal, warm',
              },
              slides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    layout: {
                      type: Type.STRING,
                      description: 'One of: title, bullets, two-column, metrics, quote, closing',
                    },
                    title: { type: Type.STRING },
                    subtitle: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    rightTitle: { type: Type.STRING },
                    rightBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    metrics: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          label: { type: Type.STRING },
                          value: { type: Type.STRING },
                          note: { type: Type.STRING },
                        },
                        required: ['label', 'value'],
                      },
                    },
                    quote: { type: Type.STRING },
                    quoteAuthor: { type: Type.STRING },
                    speakerNotes: { type: Type.STRING },
                  },
                  required: ['layout', 'title'],
                },
              },
            },
            required: ['title', 'subtitle', 'summary', 'slides'],
          },
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const validThemes = new Set(['editorial', 'executive', 'minimal', 'warm']);
      const validLayouts = new Set(['title', 'bullets', 'two-column', 'metrics', 'quote', 'closing']);
      const chosenTheme = validThemes.has(theme)
        ? theme
        : validThemes.has(parsed.suggestedTheme)
          ? parsed.suggestedTheme
          : 'editorial';

      const slides = Array.isArray(parsed.slides)
        ? parsed.slides.slice(0, 12).map((s: Record<string, unknown>, idx: number) => ({
            id: `slide-${Date.now()}-${idx}`,
            layout: validLayouts.has(String(s.layout))
              ? String(s.layout)
              : idx === 0
                ? 'title'
                : 'bullets',
            title: String(s.title || `Slide ${idx + 1}`).slice(0, 120),
            subtitle: s.subtitle ? String(s.subtitle).slice(0, 180) : undefined,
            bullets: Array.isArray(s.bullets)
              ? s.bullets.slice(0, 6).map((b) => String(b).slice(0, 180))
              : undefined,
            rightTitle: s.rightTitle ? String(s.rightTitle).slice(0, 80) : undefined,
            rightBullets: Array.isArray(s.rightBullets)
              ? s.rightBullets.slice(0, 6).map((b) => String(b).slice(0, 180))
              : undefined,
            metrics: Array.isArray(s.metrics)
              ? s.metrics.slice(0, 4).map((m: Record<string, unknown>) => ({
                  label: String(m.label || '').slice(0, 60),
                  value: String(m.value || '').slice(0, 32),
                  note: m.note ? String(m.note).slice(0, 80) : undefined,
                }))
              : undefined,
            quote: s.quote ? String(s.quote).slice(0, 260) : undefined,
            quoteAuthor: s.quoteAuthor ? String(s.quoteAuthor).slice(0, 80) : undefined,
            speakerNotes: s.speakerNotes ? String(s.speakerNotes).slice(0, 500) : undefined,
          }))
        : [];

      res.json({
        title: String(parsed.title || 'Presentation Deck').slice(0, 140),
        subtitle: String(parsed.subtitle || '').slice(0, 200),
        summary: String(parsed.summary || 'Your PPT deck is ready in Slides Studio.'),
        theme: chosenTheme,
        slides,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Visual / Vector Artwork & Diagram Studio
  app.post('/api/tools/visual', async (req, res) => {
    const { prompt, style, aspectRatio, existingSvg, refinementInstruction } = req.body ?? {};
    const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 4000) : '';
    const validRatios = new Set(['1:1', '16:9', '4:3']);
    const ratio = (validRatios.has(aspectRatio) ? aspectRatio : '4:3') as '1:1' | '16:9' | '4:3';
    const chosenStyle =
      typeof style === 'string' && style.trim() ? style.trim().slice(0, 60) : 'Editorial Vector';

    if (!promptText && !refinementInstruction) {
      res.status(400).json({ error: 'Please describe the image, illustration, or diagram to create.' });
      return;
    }

    const viewBox =
      ratio === '1:1' ? '0 0 800 800' : ratio === '16:9' ? '0 0 1200 675' : '0 0 960 720';

    const contentPrompt =
      existingSvg && refinementInstruction
        ? `Update this SVG visual (${chosenStyle} style, viewBox="${viewBox}") to address these review annotations:\n${String(refinementInstruction).slice(0, 4000)}\n\nOriginal request: ${promptText}\n\nExisting SVG:\n${String(existingSvg).slice(0, 18000)}`
        : `Design a rich, art-directed SVG visual (${chosenStyle} style, viewBox="${viewBox}") for: ${promptText}`;

    try {
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents: contentPrompt,
        config: {
          systemInstruction: `You are a senior visual designer and illustrator crafting clean, refined SVG artwork and diagrams. Produce valid, self-contained <svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"> markup with layered gradients, geometric composition, balanced whitespace, and cohesive color harmony (4-5 colors). NEVER include <script>, <foreignObject>, external URLs, or event handlers. Ensure all text fits cleanly inside the viewBox without clipping.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Short 2-5 word artwork title' },
              summary: { type: Type.STRING, description: 'One concise sentence for the chat feed' },
              palette: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '4 to 5 hex colors used in the SVG',
              },
              svgMarkup: {
                type: Type.STRING,
                description: `Complete self-contained <svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">...</svg> markup`,
              },
            },
            required: ['title', 'summary', 'palette', 'svgMarkup'],
          },
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const safeSvg = sanitizeSvgMarkup(String(parsed.svgMarkup || ''), ratio);
      const palette = Array.isArray(parsed.palette)
        ? parsed.palette
            .map((c: unknown) => String(c))
            .filter((c: string) => /^#[0-9A-Fa-f]{3,8}$/.test(c))
            .slice(0, 6)
        : ['#F5F5F4', '#0F766E', '#171717'];

      res.json({
        title: String(parsed.title || 'Generated Image').slice(0, 100),
        summary: String(parsed.summary || 'Your image is ready in Image Studio.'),
        style: chosenStyle,
        aspectRatio: ratio,
        palette,
        svgMarkup: safeSvg,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Interactive HTML Page / Prototype Builder & Refiner
  app.post('/api/tools/html', async (req, res) => {
    const { prompt, existingHtml, refinementInstruction, attachments } = req.body ?? {};
    const promptText = typeof prompt === 'string' ? prompt.trim().slice(0, 8000) : '';

    if (!promptText && !refinementInstruction) {
      res.status(400).json({ error: 'Please describe the HTML page or prototype you want to build.' });
      return;
    }

    try {
      const ai = getAiClient();
      const requestBody =
        existingHtml && refinementInstruction
          ? `Revise the following single-file HTML page to address every review comment cleanly:\n\nReview comments:\n${String(refinementInstruction).slice(0, 4000)}\n\nExisting HTML:\n${String(existingHtml).slice(0, 30000)}`
          : `Build a polished, responsive, self-contained single-file HTML5 document (with inline <style> and optional vanilla <script> interactivity) for:\n${promptText}`;

      const userParts = buildPartsFromMessage({
        role: 'user',
        content: requestBody,
        attachments: Array.isArray(attachments) ? attachments : [],
      });

      const response = await ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents: [{ role: 'user', parts: userParts }],
        config: {
          systemInstruction:
            'You are a senior frontend designer creating clean, responsive, self-contained HTML5 prototypes, landing cards, interactive tools, and visual pages. Use crisp typography, generous whitespace, modern CSS inside <style>, and lightweight vanilla JS inside <script> when interactivity helps. Do NOT rely on external CDN scripts or broken external image URLs. Never include <base> tags or meta-refresh redirects.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Short descriptive page title' },
              subtitle: { type: Type.STRING, description: 'Brief 1-line description of what this HTML page does' },
              summary: { type: Type.STRING, description: 'One concise sentence for the chat thread' },
              html: {
                type: Type.STRING,
                description: 'Complete self-contained <!doctype html> document with inline CSS and optional JS',
              },
            },
            required: ['title', 'subtitle', 'summary', 'html'],
          },
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        title: String(parsed.title || 'HTML Prototype').slice(0, 140),
        subtitle: String(parsed.subtitle || 'Interactive single-file HTML').slice(0, 200),
        summary: String(parsed.summary || 'Your HTML page is ready in HTML Studio.'),
        html: sanitizeGeneratedHtml(String(parsed.html || '')),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Luma server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
