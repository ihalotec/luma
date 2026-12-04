# Luma — Streamlined AI Chat Workspace

Luma is a minimalist, responsive ChatGPT-style workspace focused on everyday conversation and practical general tools—without GPT stores, Codex clutter, or visual noise.

## Capabilities
- **Everyday Chat & Multimodal Q&A**: Stream responses via a Luna model, attach photos (PNG, JPG, WebP, GIF) and text documents (TXT, MD, CSV, JSON) via drag-and-drop or file picker, use `/` slash-command templates, dictate via microphone, and copy, edit, regenerate, or read messages aloud.
- **Doc Studio**: Draft and edit structured documents in a split-pane Markdown canvas, refine tone/length in one click, and export to `.docx`, `.md`, or print/PDF.
- **Slides Studio (PPT Designer)**: Generate 5–8 slide presentations with multiple layouts, switch between four clean slide themes, edit slides inline, reorder or add slides, present full-screen, and download real `.pptx` PowerPoint files.
- **Visual Studio**: Create minimalist vector illustrations and diagrams, inspect/copy color palettes, iterate prompts, and export as `.svg` or 2x `.png`.
- **Clutter-Free Navigation**: Collapsible sidebar with instant search, recency-grouped history, Pin/Rename/Delete, Temporary (unsaved) chats, and Light/Dark mode.

## Setup & Scripts
1. Set `LLM_API_KEY` in the server environment (or AI Studio **Settings > Secrets**). `OPENAI_API_KEY` is a fallback alias. Set `LLM_BASE_URL` if you use a different OpenAI-compatible endpoint. See [`.env.example`](.env.example). Do not expose the key to the browser. Luma selects Luna-family routes from the endpoint, with `luna` as the fallback.
   - PDF input is not supported by this integration. Attach the document text as TXT or Markdown. Printing a generated document to PDF is unaffected.
2. Run locally:
   - `npm run dev` — starts the Express + Vite full-stack server on port `3000`.
   - `npm test` — runs unit & API regression tests (`node:test` via `tsx`).
   - `npm run test:e2e` — runs synthetic browser E2E tests against a local server + fake upstream (no real API key required).
   - `npm run lint` — runs TypeScript type checking (`tsc --noEmit`).
   - `npm run build` — builds the production frontend bundle into `dist/`.
