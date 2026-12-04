# Luma — Streamlined AI Chat Workspace

Luma is a minimalist, responsive ChatGPT-style workspace focused on everyday conversation and practical general tools—without GPT stores, Codex clutter, or visual noise.

## Capabilities
- **Everyday Chat & Multimodal Q&A**: Stream responses via Luna or Google Gemini (`gemini-4-hydrogen`), attach photos (PNG, JPG, WebP, GIF) and text documents (TXT, MD, CSV, JSON) via drag-and-drop or file picker, use `/` slash-command templates, dictate via microphone, and copy, edit, regenerate, or read messages aloud.
- **Doc Studio**: Draft and edit structured documents in a split-pane Markdown canvas, refine tone/length in one click, and export to `.docx`, `.md`, or print/PDF.
- **Slides Studio (PPT Designer)**: Generate 5–8 slide presentations with multiple layouts, switch between four clean slide themes, edit slides inline, reorder or add slides, present full-screen, and download real `.pptx` PowerPoint files.
- **Visual Studio**: Create minimalist vector illustrations and diagrams, inspect/copy color palettes, iterate prompts, and export as `.svg` or 2x `.png`.
- **Clutter-Free Navigation**: Collapsible sidebar with instant search, recency-grouped history, Pin/Rename/Delete, Temporary (unsaved) chats, and Light/Dark mode.

## Setup & Scripts
1. Set server-side API keys in the environment (or AI Studio **Settings > Secrets**):
   - `LLM_API_KEY` (or `OPENAI_API_KEY`) + optional `LLM_BASE_URL` for **Luna** (auto-routes Luna-family models, fallback `luna`).
   - `GEMINI_API_KEY` for **Gemini** (`gemini-4-hydrogen` via `@google/genai`).
   - See [`.env.example`](.env.example). Never expose API keys to the browser.
   - PDF input is not supported by this integration. Attach the document text as TXT or Markdown. Printing a generated document to PDF is unaffected.
2. Run locally:
   - `npm run dev` — starts the Express + Vite full-stack server on port `3000`.
   - `npm test` — runs unit & API regression tests (`node:test` via `tsx`).
   - `npm run test:e2e` — runs synthetic browser E2E tests against a local server + fake upstream (no real API key required).
   - `npm run lint` — runs TypeScript type checking (`tsc --noEmit`).
   - `npm run build` — builds the production frontend bundle into `dist/`.
