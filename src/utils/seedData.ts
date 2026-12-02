import type { ChatThread } from '../types/chat';

export function createSeedThreads(now: number = Date.now()): ChatThread[] {
  const twoHoursAgo = now - 2 * 60 * 60 * 1000;
  const yesterday = now - 26 * 60 * 60 * 1000;
  const threeDaysAgo = now - 3 * 24 * 60 * 60 * 1000;

  return [
    {
      id: 'seed-ppt-launch',
      title: 'Q4 Product Launch Deck',
      createdAt: twoHoursAgo - 60000,
      updatedAt: twoHoursAgo,
      pinned: true,
      messages: [
        {
          id: 'seed-ppt-m1',
          role: 'user',
          toolMode: 'slides',
          content: 'Design a clean 5-slide presentation deck for our Q4 launch of the Quiet Home Air Purifier.',
          createdAt: twoHoursAgo - 60000,
        },
        {
          id: 'seed-ppt-m2',
          role: 'assistant',
          toolMode: 'slides',
          content:
            'I created a 5-slide launch deck for the **Quiet Home Air Purifier**. You can browse slides, switch themes, edit text directly, present full-screen, or download the `.pptx` file in the Slides Studio.',
          createdAt: twoHoursAgo,
          artifact: {
            id: 'art-deck-q4',
            type: 'slides',
            title: 'Quiet Home Air Purifier — Q4 Launch',
            subtitle: 'Product Strategy & Go-to-Market Plan',
            theme: 'editorial',
            updatedAt: twoHoursAgo,
            slides: [
              {
                id: 's1',
                layout: 'title',
                title: 'Quiet Home Air Purifier',
                subtitle: 'Q4 Product Launch & Go-to-Market Strategy · November 2026',
                speakerNotes: 'Open with the core customer pain point: loud bedroom purifiers.',
              },
              {
                id: 's2',
                layout: 'bullets',
                title: 'Why Now: The Bedroom Noise Gap',
                subtitle: 'Customer interviews across 420 households highlighted three recurring issues',
                bullets: [
                  '68% of owners turn off purifiers at night because fan hum exceeds 34 dB',
                  'Bulky plastic housings clash with modern bedroom and studio interiors',
                  'Confusing filter subscription reminders cause 41% of users to run expired HEPA filters',
                ],
                speakerNotes: 'Emphasize that whisper-quiet operation (21 dB sleep mode) is our differentiator.',
              },
              {
                id: 's3',
                layout: 'metrics',
                title: 'Hardware & Commercial Targets',
                subtitle: 'Core Q4 launch benchmarks',
                metrics: [
                  { label: 'Sleep Acoustic Floor', value: '21 dB', note: 'Quieter than a library whisper' },
                  { label: 'HEPA H13 Capture', value: '99.97%', note: 'Down to 0.3 microns' },
                  { label: 'Q4 Pre-Order Goal', value: '12,500', note: 'Direct + select retail' },
                ],
                speakerNotes: 'Walk through the acoustic advantage first, then commercial volume.',
              },
              {
                id: 's4',
                layout: 'two-column',
                title: 'Launch Rollout Plan',
                subtitle: 'Phased execution from pre-order to holiday peak',
                bullets: [
                  'Week 1–2: Early-access drop for 18,000 waitlist subscribers',
                  'Week 3: Acoustic comparison videos with independent home reviewers',
                  'Week 4: Retail display placement across 40 flagship stores',
                ],
                rightTitle: 'Retention & Filter Care',
                rightBullets: [
                  'Tap-to-reorder NFC tag integrated under the top grille',
                  'Automated 9-month filter health alerts with zero app bloat',
                  '3-year motor warranty included as standard',
                ],
                speakerNotes: 'Highlight how the NFC reorder removes friction without forcing an account.',
              },
              {
                id: 's5',
                layout: 'closing',
                title: 'Next Steps & Launch Readiness',
                subtitle: 'Final sign-off required by October 18 for November 4 public release',
                bullets: [
                  'Approve final packaging dielines and acoustic lab sheet',
                  'Lock retail allocation split (65% direct / 35% flagship partners)',
                  'Confirm press kit embargo lift at 09:00 EST',
                ],
                speakerNotes: 'Close by asking for sign-off on the retail allocation split.',
              },
            ],
          },
        },
      ],
    },
    {
      id: 'seed-doc-brief',
      title: 'Team Offsite Agenda & Brief',
      createdAt: yesterday - 60000,
      updatedAt: yesterday,
      pinned: false,
      messages: [
        {
          id: 'seed-doc-m1',
          role: 'user',
          toolMode: 'doc',
          content: 'Draft a concise two-day team offsite brief covering product planning, customer insights, and workshops.',
          createdAt: yesterday - 60000,
        },
        {
          id: 'seed-doc-m2',
          role: 'assistant',
          toolMode: 'doc',
          content:
            'Your two-day offsite brief is ready in **Doc Studio**. You can edit any section inline, refine the tone with one click, or export to `.docx` and Markdown.',
          createdAt: yesterday,
          artifact: {
            id: 'art-doc-offsite',
            type: 'document',
            title: 'H1 Product & Design Offsite Brief',
            subtitle: 'Two-day working session · 18 attendees · Portland Studio',
            category: 'Planning Brief',
            updatedAt: yesterday,
            content: `## Objective

Align product, engineering, and design on our three highest-impact initiatives for H1, ground every roadmap bet in recent customer interviews, and leave with clear owners and 30-day milestones.

## Day 1 — Clarity & Customer Reality

- **09:00 – 09:45 · Opening Context**: Review Q4 retention trends, support themes, and core north-star metrics.
- **10:00 – 11:30 · Voice of the Customer**: Playback of five 3-minute user clips followed by affinity mapping.
- **13:00 – 15:00 · Architecture & Friction Audit**: Identify top workflow bottlenecks slowing everyday users down.
- **15:30 – 17:00 · Three Big Bets**: Pitch and stress-test candidate H1 initiatives in small cross-functional trios.

## Day 2 — Commitment & Execution

- **09:30 – 11:30 · Scope & Trade-offs**: Explicitly list what we are **not** building this half to protect quality.
- **13:00 – 14:30 · 30-60-90 Milestones**: Define launch dates, owners, and measurable success criteria.
- **14:45 – 15:30 · Wrap & Commitments**: Read back single-page roadmap charter and confirm weekly review cadence.

## Pre-Read Checklist

1. Share your top three customer friction quotes in the shared folder by Tuesday 17:00.
2. Bring one concrete example of a feature we can simplify or retire.
3. Review the Q4 metric snapshot (5-minute read).`,
          },
        },
      ],
    },
    {
      id: 'seed-visual-diagram',
      title: 'Minimalist Sunlit Studio Poster',
      createdAt: threeDaysAgo - 60000,
      updatedAt: threeDaysAgo,
      pinned: false,
      messages: [
        {
          id: 'seed-vis-m1',
          role: 'user',
          toolMode: 'visual',
          content: 'Create a minimalist editorial poster illustration of a sunlit architectural arch with warm shadows.',
          createdAt: threeDaysAgo - 60000,
        },
        {
          id: 'seed-vis-m2',
          role: 'assistant',
          toolMode: 'visual',
          content:
            'I designed a minimalist architectural illustration in **Visual Studio**. You can inspect the palette, iterate on the prompt, or export it as a crisp `.svg` or high-resolution `.png`.',
          createdAt: threeDaysAgo,
          artifact: {
            id: 'art-vis-arch',
            type: 'visual',
            title: 'Sunlit Architectural Arch',
            prompt: 'Minimalist editorial poster illustration of a sunlit architectural arch with warm shadows',
            style: 'Editorial Vector',
            aspectRatio: '4:3',
            palette: ['#F6F1EA', '#E3D5C5', '#0F766E', '#C26D4A', '#1C1917'],
            updatedAt: threeDaysAgo,
            svgMarkup: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 720">
  <defs>
    <linearGradient id="skyWarm" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F8F4EE" />
      <stop offset="100%" stop-color="#EADFD2" />
    </linearGradient>
    <linearGradient id="archShadow" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1C1917" stop-opacity="0.18" />
      <stop offset="100%" stop-color="#1C1917" stop-opacity="0.02" />
    </linearGradient>
  </defs>
  <rect width="960" height="720" fill="url(#skyWarm)" />
  <circle cx="660" cy="210" r="88" fill="#C26D4A" opacity="0.88" />
  <path d="M180 720 L180 310 C180 155 310 70 460 70 C610 70 740 155 740 310 L740 720 Z" fill="#E3D5C5" />
  <path d="M265 720 L265 330 C265 210 355 140 460 140 C565 140 655 210 655 330 L655 720 Z" fill="#F6F1EA" />
  <path d="M265 720 L485 500 L655 720 Z" fill="url(#archShadow)" />
  <rect x="265" y="510" width="390" height="120" fill="#0F766E" opacity="0.88" />
  <path d="M265 510 L655 510 L585 630 L265 630 Z" fill="#115E59" opacity="0.52" />
  <rect x="330" y="365" width="90" height="145" rx="45" fill="#1C1917" opacity="0.85" />
  <rect x="0" y="630" width="960" height="90" fill="#F6F1EA" />
  <line x1="120" y1="630" x2="840" y2="630" stroke="#1C1917" stroke-opacity="0.12" stroke-width="1.5" />
  <text x="120" y="680" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="600" letter-spacing="3" fill="#44403C">ATELIER EDITION · 01</text>
</svg>`,
          },
        },
      ],
    },
  ];
}
