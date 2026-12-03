import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDocumentStats,
  extractUserTurns,
  filterThreads,
  formatArtifactCommentsForChat,
  formatFileSize,
  formatSkillMarkdown,
  generateThreadTitle,
  getNextSidebarMode,
  groupThreadsByRecency,
  matchPromptTemplates,
  parseSkillMarkdown,
  partitionThreadsByProject,
  reorderSlides,
  slugifySkillName,
  validateFileForAttachment,
} from './chatLogic';
import { createLongSampleThread } from './seedData';
import type { ChatMessage, ChatThread, HtmlArtifact, SlideItem } from '../types/chat';

test('validateFileForAttachment accepts valid images and documents and rejects oversized or unsupported files', () => {
  const png = validateFileForAttachment({ name: 'photo.png', type: 'image/png', size: 1024 }, 0);
  assert.equal(png.valid, true);
  assert.equal(png.kind, 'image');

  const md = validateFileForAttachment({ name: 'notes.md', type: '', size: 512 }, 1);
  assert.equal(md.valid, true);
  assert.equal(md.kind, 'document');

  const tooBig = validateFileForAttachment({ name: 'huge.pdf', type: 'application/pdf', size: 12 * 1024 * 1024 }, 0);
  assert.equal(tooBig.valid, false);

  const unsupported = validateFileForAttachment({ name: 'archive.exe', type: 'application/x-msdownload', size: 400 }, 0);
  assert.equal(unsupported.valid, false);

  const maxCount = validateFileForAttachment({ name: 'extra.png', type: 'image/png', size: 400 }, 4);
  assert.equal(maxCount.valid, false);
});

test('generateThreadTitle formats user prompt cleanly and handles attachment-only and HTML prompts', () => {
  assert.equal(generateThreadTitle('   draft a launch memo for q4   '), 'Draft a launch memo for q4');
  assert.equal(generateThreadTitle('/ppt quarterly revenue summary'), 'Quarterly revenue summary');
  assert.equal(
    generateThreadTitle('', [
      { id: '1', name: 'receipt.jpg', mimeType: 'image/jpeg', size: 500, kind: 'image' },
    ]),
    'Review: receipt.jpg'
  );
  assert.equal(generateThreadTitle('', [], 'slides'), 'New Presentation');
  assert.equal(generateThreadTitle('', [], 'html'), 'New HTML Page');
});

test('groupThreadsByRecency separates pinned, today, yesterday, previous 7 days, and older', () => {
  const now = new Date('2026-12-02T14:00:00Z').getTime();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;

  const makeThread = (id: string, updatedAt: number, pinned = false): ChatThread => ({
    id,
    title: id,
    createdAt: updatedAt,
    updatedAt,
    pinned,
    messages: [],
  });

  const groups = groupThreadsByRecency(
    [
      makeThread('older', now - 14 * day),
      makeThread('pinned', now - 10 * day, true),
      makeThread('today', now - 1 * hour),
      makeThread('yesterday', now - 1 * day),
      makeThread('week', now - 4 * day),
    ],
    now
  );

  assert.deepEqual(
    groups.map((g) => g.label),
    ['Pinned', 'Today', 'Yesterday', 'Previous 7 days', 'Older']
  );
  assert.equal(groups[0].threads[0].id, 'pinned');
});

test('partitionThreadsByProject groups threads into valid projects and leaves orphans ungrouped', () => {
  const threads: ChatThread[] = [
    { id: 't1', title: 'A', projectId: 'p1', createdAt: 1, updatedAt: 100, pinned: false, messages: [] },
    { id: 't2', title: 'B', projectId: 'p1', createdAt: 2, updatedAt: 50, pinned: true, messages: [] },
    { id: 't3', title: 'C', projectId: 'deleted-proj', createdAt: 3, updatedAt: 80, pinned: false, messages: [] },
    { id: 't4', title: 'D', projectId: null, createdAt: 4, updatedAt: 90, pinned: false, messages: [] },
  ];

  const result = partitionThreadsByProject(threads, new Set(['p1']));
  assert.deepEqual(
    result.byProject.p1.map((t) => t.id),
    ['t2', 't1']
  );
  assert.deepEqual(
    result.ungrouped.map((t) => t.id),
    ['t4', 't3']
  );
});

test('formatArtifactCommentsForChat compiles open comments cleanly and ignores resolved ones', () => {
  const htmlArt: HtmlArtifact = {
    id: 'h1',
    type: 'html',
    title: 'Pricing Card',
    subtitle: 'Interactive toggle',
    html: '<html></html>',
    updatedAt: 1,
  };

  const text = formatArtifactCommentsForChat(htmlArt, [
    {
      id: 'c1',
      x: 42,
      y: 28,
      targetLabel: 'HTML pin #1',
      body: 'Make the CTA button larger',
      createdAt: 1,
      resolved: false,
    },
    {
      id: 'c2',
      targetLabel: 'HTML pin #2',
      body: 'Already handled',
      createdAt: 2,
      resolved: true,
    },
  ]);

  assert.match(text, /HTML page "Pricing Card"/);
  assert.match(text, /1\. \[HTML pin #1 at \(42%, 28%\)\]: Make the CTA button larger/);
  assert.doesNotMatch(text, /Already handled/);
});

test('filterThreads searches both titles and message content case-insensitively', () => {
  const threads: ChatThread[] = [
    {
      id: '1',
      title: 'Budget Review',
      createdAt: 1,
      updatedAt: 1,
      pinned: false,
      messages: [{ id: 'm1', role: 'user', content: 'Analyze Q3 travel costs', createdAt: 1 }],
    },
    {
      id: '2',
      title: 'Design Notes',
      createdAt: 2,
      updatedAt: 2,
      pinned: false,
      messages: [{ id: 'm2', role: 'user', content: 'Typography hierarchy', createdAt: 2 }],
    },
  ];

  assert.equal(filterThreads(threads, 'travel').length, 1);
  assert.equal(filterThreads(threads, 'DESIGN').length, 1);
  assert.equal(filterThreads(threads, '').length, 2);
});

test('computeDocumentStats calculates words, characters, and reading time accurately', () => {
  const stats = computeDocumentStats('## Heading\n\nOne two three four five.');
  assert.equal(stats.words, 6);
  assert.equal(stats.readingMinutes, 1);
  assert.ok(stats.characters > 20);
});

test('reorderSlides moves slides cleanly and ignores out-of-bounds indices', () => {
  const slides: SlideItem[] = [
    { id: 'a', layout: 'title', title: 'A' },
    { id: 'b', layout: 'bullets', title: 'B' },
    { id: 'c', layout: 'closing', title: 'C' },
  ];

  assert.deepEqual(
    reorderSlides(slides, 0, 2).map((s) => s.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    reorderSlides(slides, -1, 2).map((s) => s.id),
    ['a', 'b', 'c']
  );
});

test('matchPromptTemplates filters slash commands including /ppt and /html accurately', () => {
  assert.equal(matchPromptTemplates('hello').length, 0);
  assert.ok(matchPromptTemplates('/').length >= 5);
  const pptMatches = matchPromptTemplates('/pp');
  assert.equal(pptMatches.length, 1);
  assert.equal(pptMatches[0].toolMode, 'slides');
  const htmlMatches = matchPromptTemplates('/ht');
  assert.equal(htmlMatches.length, 1);
  assert.equal(htmlMatches[0].toolMode, 'html');
});

test('formatFileSize renders B, KB, and MB cleanly', () => {
  assert.equal(formatFileSize(500), '500 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(1024 * 1024 * 2.5), '2.5 MB');
});

test('getNextSidebarMode cycles through all 3 ChatGPT-style states cleanly', () => {
  assert.equal(getNextSidebarMode('expanded'), 'mini');
  assert.equal(getNextSidebarMode('mini'), 'hidden');
  assert.equal(getNextSidebarMode('hidden'), 'expanded');
});

test('extractUserTurns extracts numbered user messages with clean truncated previews', () => {
  const longText = 'A'.repeat(120);
  const messages: ChatMessage[] = [
    { id: 'u1', role: 'user', content: 'First question about architecture', createdAt: 1 },
    { id: 'a1', role: 'assistant', content: 'Assistant answer 1', createdAt: 2 },
    { id: 'u2', role: 'user', content: longText, createdAt: 3 },
    { id: 'a2', role: 'assistant', content: 'Assistant answer 2', createdAt: 4 },
  ];

  const turns = extractUserTurns(messages);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].id, 'u1');
  assert.equal(turns[0].turnNumber, 1);
  assert.equal(turns[0].preview, 'First question about architecture');
  assert.equal(turns[1].turnNumber, 2);
  assert.ok(turns[1].preview.endsWith('...'));
  assert.ok(turns[1].preview.length <= 96);
});

test('createLongSampleThread provides a rich multi-turn conversation for vertical dot navigation', () => {
  const longThread = createLongSampleThread();
  const turns = extractUserTurns(longThread.messages);
  assert.ok(turns.length >= 10);
  assert.equal(longThread.messages.length, turns.length * 2);
});

test('slugifySkillName normalizes names cleanly into URL/command slugs', () => {
  assert.equal(slugifySkillName('Architecture & Diagrams!'), 'architecture-diagrams');
  assert.equal(slugifySkillName('   '), 'custom-skill');
});

test('parseSkillMarkdown parses YAML frontmatter and falls back to H1 heading cleanly', () => {
  const withFrontmatter = `---
name: api-contract-auditor
description: "Audit REST and RPC payloads"
---

# API Contract Auditor

Check pagination, error envelopes, and auth checks.`;
  const parsed = parseSkillMarkdown(withFrontmatter, 'fallback.md');
  assert.equal(parsed.name, 'api-contract-auditor');
  assert.equal(parsed.slug, 'api-contract-auditor');
  assert.equal(parsed.description, 'Audit REST and RPC payloads');
  assert.match(parsed.instructions, /Check pagination, error envelopes/);

  const headingOnly = `# Release Checklist\n\nVerify migrations and rollback notes before shipping.`;
  const parsedFallback = parseSkillMarkdown(headingOnly, 'release.md');
  assert.equal(parsedFallback.name, 'Release Checklist');
  assert.equal(parsedFallback.slug, 'release-checklist');
  assert.match(parsedFallback.description, /Verify migrations/);
});

test('formatSkillMarkdown generates portable SKILL.md frontmatter', () => {
  const md = formatSkillMarkdown({
    name: 'SQL Reviewer',
    slug: 'sql-reviewer',
    description: 'Check indexes and "unsafe" queries',
    instructions: 'Inspect query plans and parameterized bindings.',
  });
  assert.match(md, /^---\nname: sql-reviewer\ndescription: "Check indexes and 'unsafe' queries"\n---/);
  assert.match(md, /# SQL Reviewer/);
  assert.match(md, /Inspect query plans/);
});

