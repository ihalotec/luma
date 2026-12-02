# ADR 0001: Streamlined Chat Workspace & Server-Side Studio Architecture

- **Date**: 2026-12-02
- **Status**: Accepted

## Context
The user requested a sleek, clutter-free ChatGPT-style interface focused on everyday conversation, photo/document Q&A, document creation, slide deck (PPT) design, and visual creation—explicitly omitting GPT stores, Codex apps, and heavy UI chrome. During setup, paid-tier model selection was declined.

## Decision
1. **Model & Server Boundary**: All AI calls run server-side through Express endpoints in `server.ts` using `gemini-4-hydrogen` via `@google/genai`, keeping `GEMINI_API_KEY` strictly on the server.
   - `POST /api/chat/stream` streams conversational and multimodal responses (images, PDFs, text files) via Server-Sent Events (SSE) with configurable `ThinkingLevel.LOW` (Fast) or `ThinkingLevel.HIGH` (Deep).
   - `POST /api/tools/document`, `POST /api/tools/slides`, and `POST /api/tools/visual` use structured JSON `responseSchema` contracts so outputs render reliably in interactive split-screen studios.
2. **Real Client-Side Office & Image Exporters**:
   - Slide decks export to real PowerPoint `.pptx` files via `pptxgenjs`.
   - Documents export to real Word `.docx` files via `docx`, plus Markdown `.md` and print/PDF.
   - Visual creations generate structured vector artwork sanitized by an allowlist-based `sanitizeSvgMarkup` utility and rendered exclusively through `<img>` data URLs (never raw `dangerouslySetInnerHTML`), exporting cleanly to `.svg` and 2x `.png`.
3. **Minimalist UX & Local Persistence**:
   - Conversations and user preferences persist in browser `localStorage` with deterministic example artifacts seeded on first visit so Doc Studio, Slides Studio, and Visual Studio are immediately inspectable.
   - Temporary Chat mode allows incognito sessions without writing to history.

## Consequences
- Zero paid-tier lock-in while delivering responsive streaming chat, multimodal photo/document Q&A, real `.pptx`/`.docx`/`.svg`/`.png` exports, and clean security boundaries.
- Photorealistic raster image generation (which requires a paid image model) is intentionally omitted in favor of sanitized vector illustration/diagram creation unless the user later enables a paid API key.
