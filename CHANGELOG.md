# Changelog

All notable changes to **Luma** are documented in this file.

## [1.0.0] - 2026-12-02

### Added
- **Streamlined Chat Workspace**: ChatGPT-inspired minimalist layout with collapsible sidebar, recency-grouped history (Pinned, Today, Yesterday, Previous 7 days, Older), live search, pin/rename/delete actions, temporary (unsaved) chat mode, and Light/Dark theme support.
- **Multimodal Chat & Composer**: Unified composer supporting drag-and-drop or file-picker photo and document attachments (PNG, JPG, WebP, GIF, PDF, TXT, MD, CSV, JSON), slash-command prompt templates (`/`), voice dictation, Fast vs Deep reasoning toggle, message editing, copy, regenerate, and read-aloud.
- **Doc Studio**: Split-screen live document editor with Preview/Edit modes, word and reading-time counters, one-click AI refinement (Shorter, Executive tone, Action table), and `.docx`, `.md`, and print/PDF export.
- **Slides Studio (PPT Designer)**: Interactive 16:9 presentation builder with four visual themes, layout variants (Title, Bullets, Metrics, Two-Column, Quote, Closing), inline slide editor, slide reordering, fullscreen Presenter Mode, and real `.pptx` PowerPoint download.
- **Visual Studio**: Bespoke vector illustration and diagram creator with strict SVG sanitization, interactive color palette swatches, prompt iteration, and `.svg` plus 2x `.png` export.
- **Server-Side Gemini API Routes**: Express backend (`server.ts`) exposing `/api/chat/stream` (SSE), `/api/tools/document`, `/api/tools/slides`, `/api/tools/visual`, and `/api/health` backed by `gemini-4-hydrogen`.
- **Automated Unit Tests**: Added `node:test` suites covering chat state logic, attachment validation, thread grouping, slash commands, slide reordering, and SVG security sanitization.

### Refined
- Auto-collapse sidebar to a compact desktop mini icon rail when opening Studio or manually collapsing, preserving instant access to Expand, New Chat, Search, Tools, Theme, and Settings.
- Added drag-to-resize Studio split handle (34%–68%, keyboard arrows + double-click reset) and removed the redundant header Studio toggle button so Studio opens cleanly from artifact clicks and closes via its close button.
- Upgraded composer with clipboard screenshot paste, full-window file drop overlay, keyboard-hinted slash template popover, and elevated ChatGPT-style floating card surface.
- Added ChatGPT-style header mode/style menu (`Luma · Fast / Deep`), active thread title indicator, assistant LumaMark glyph, shimmer streaming state, floating scroll-to-bottom jump button, toast feedback, slide layout switcher, and visual style presets.
