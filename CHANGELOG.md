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
- Auto-collapse sidebar when opening Split Studio Canvas or transitioning to mobile viewports so Chat and Studio share the viewport without crowding.
- Enforced single-row composer toolbar with right-pinned dictation and send buttons across split-pane widths.
- Removed duplicate sidebar wordmark so branding appears cleanly once in the workspace header.
- Adjusted Visual Studio editorial arch footer spacing for clean caption legibility.
