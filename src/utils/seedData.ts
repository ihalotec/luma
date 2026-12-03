import type { ChatThread, ProjectFolder, WorkspaceSkill } from '../types/chat';

export function createDefaultSkills(now: number = Date.now()): WorkspaceSkill[] {
  return [
    {
      id: 'skill-architecture',
      name: 'Architecture & Diagrams',
      slug: 'architecture-diagrams',
      description: 'Structures system design answers with clickable multi-phase diagrams, trade-offs, and failure modes.',
      category: 'engineering',
      enabled: true,
      builtIn: true,
      updatedAt: now,
      instructions: `When answering system design, migration, or infrastructure questions:
1. Start with a direct architectural recommendation tailored to the user's scale.
2. Include a clickable \`\`\`diagram\`\`\` JSON block showing phases, highlighted target nodes, and fallback/rollback paths.
3. Explicitly call out failure modes, data-ownership boundaries, and operational trade-offs.`,
    },
    {
      id: 'skill-benchmarks',
      name: 'Data & Decision Matrix',
      slug: 'data-benchmarks',
      description: 'Adds benchmark bar charts, KPI stats cards, and interactive weighted decision matrices for comparisons.',
      category: 'analysis',
      enabled: false,
      builtIn: true,
      updatedAt: now,
      instructions: `When comparing technologies, vendors, or performance benchmarks:
1. Include a \`\`\`chart-bar\`\`\` or \`\`\`chart-multi\`\`\` JSON block for visual metric comparison.
2. When choosing between 2+ options with competing trade-offs, include an interactive \`\`\`decision-matrix\`\`\` JSON block so the user can adjust weights live.
3. Highlight the clearest quantitative takeaway and cite assumptions cleanly.`,
    },
    {
      id: 'skill-wireframer',
      name: 'UI/UX Wireframer',
      slug: 'ui-wireframer',
      description: 'Generates clickable interactive wireframes and concise component behavior specifications.',
      category: 'design',
      enabled: false,
      builtIn: true,
      updatedAt: now,
      instructions: `When designing interfaces, screens, or product flows:
1. Include a clickable \`\`\`wireframe\`\`\` JSON block with realistic regions (header, metric, chart, panel, cta) and detailed interaction specs on each region.
2. Keep visual hierarchy calm, scannable, and mobile-aware.
3. Specify empty, loading, and error states concisely.`,
    },
    {
      id: 'skill-executive-writer',
      name: 'Executive Writer',
      slug: 'executive-writer',
      description: 'Writes crisp BLUF memos, proposals, and status updates with clear owners and next steps.',
      category: 'writing',
      enabled: false,
      builtIn: true,
      updatedAt: now,
      instructions: `Write with bottom-line-up-front (BLUF) clarity:
1. Open with a 1–2 sentence executive takeaway.
2. Use short scannable headings, concrete metrics, and tight bullet points.
3. End with a clear Next Steps table listing Action, Owner, and Target Date. Avoid fluff or hedging.`,
    },
    {
      id: 'skill-code-reviewer',
      name: 'Security & Code Reviewer',
      slug: 'code-reviewer',
      description: 'Reviews code for edge cases, security boundaries, performance traps, and clean diffs.',
      category: 'engineering',
      enabled: false,
      builtIn: true,
      updatedAt: now,
      instructions: `When reviewing code or PRs:
1. Prioritize findings by severity: Critical (security/data loss), High (bugs/races), and Polish (clarity).
2. Check input validation, auth boundaries, error handling, and resource cleanup.
3. Provide concise, drop-in corrected code blocks rather than abstract advice.`,
    },
  ];
}

export function createSeedProjects(now: number = Date.now()): ProjectFolder[] {
  return [
    {
      id: 'proj-product-launch',
      name: 'Product Launch',
      color: 'teal',
      createdAt: now - 5 * 24 * 60 * 60 * 1000,
    },
    {
      id: 'proj-team-ops',
      name: 'Team & Planning',
      color: 'amber',
      createdAt: now - 4 * 24 * 60 * 60 * 1000,
    },
  ];
}

export const LONG_SAMPLE_THREAD_ID = 'seed-long-architecture';

export function createLongSampleThread(now: number = Date.now()): ChatThread {
  const start = now - 35 * 60 * 1000;
  const step = (mins: number) => start + mins * 60 * 1000;

  return {
    id: LONG_SAMPLE_THREAD_ID,
    title: 'Companion App & Telemetry Architecture',
    projectId: null,
    createdAt: start,
    updatedAt: now - 5 * 60 * 1000,
    pinned: false,
    messages: [
      {
        id: 'long-u1',
        role: 'user',
        toolMode: 'chat',
        content:
          "We're planning our Q4 web + companion app architecture for the Quiet Air Purifier. What's the cleanest way to structure real-time device telemetry without over-engineering?",
        createdAt: step(0),
      },
      {
        id: 'long-a1',
        role: 'assistant',
        toolMode: 'chat',
        thinkingDurationMs: 4200,
        thinking: `1. Fleet scale is 10k–50k consumer IoT units, so ~833 writes/sec at 1-minute cadence — well below Kafka territory.\n2. Separate hot state (current PM2.5 + fan mode) from cold time-series history (30-day charts) so companion app opens stay sub-50ms.\n3. Compare MQTT + SSE against full bidirectional WebSockets: SSE simplifies mobile reconnects and load-balancer draining.\n4. Structure the rollout as a clean phased architecture diagram so firmware and backend teams share one mental model.`,
        searchQueries: [
          'IoT MQTT telemetry ingestion architecture PostgreSQL Redis',
          'Server-Sent Events vs WebSockets companion app live updates',
        ],
        references: [
          {
            id: 'ref-a1-1',
            index: 1,
            title: 'MQTT over TLS 1.3 Best Practices for Connected Devices',
            url: 'https://mqtt.org/mqtt-specification/',
            domain: 'mqtt.org',
            snippet: 'OASIS MQTT 5.0 specification covering QoS levels, keep-alive intervals, and mutual TLS session resumption.',
          },
          {
            id: 'ref-a1-2',
            index: 2,
            title: 'PostgreSQL Table Partitioning for Time-Series Workloads',
            url: 'https://www.postgresql.org/docs/current/ddl-partitioning.html',
            domain: 'postgresql.org',
            snippet: 'Declarative range partitioning enables fast drop-partition retention without vacuum bloat.',
          },
          {
            id: 'ref-a1-3',
            index: 3,
            title: 'Using Server-Sent Events (SSE) — MDN Web Docs',
            url: 'https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events',
            domain: 'developer.mozilla.org',
            snippet: 'Native browser reconnection, Last-Event-ID replay, and standard HTTP/2 multiplexing for live feeds.',
          },
          {
            id: 'ref-a1-4',
            index: 4,
            title: 'Redis Time-Critical State Caching Patterns',
            url: 'https://redis.io/docs/latest/develop/data-types/hashes/',
            domain: 'redis.io',
            snippet: 'Storing compact per-device telemetry snapshots in Redis Hashes for O(1) companion app reads.',
          },
        ],
        content: `For a connected home appliance launching at 10k–50k units, keep the ingestion path intentionally boring and observable. Click any node in the architecture diagram below to inspect its exact responsibility:

\`\`\`diagram
{
  "title": "Telemetry & live companion architecture",
  "subtitle": "Click any component to inspect throughput, protocol, and ownership.",
  "phases": [
    {
      "title": "Phase 1 — Device ingestion path",
      "layout": "row",
      "nodes": [
        {
          "id": "purifiers",
          "label": "Quiet Purifiers",
          "sublabel": "10k–50k units · mTLS",
          "detail": "Publishes compact 120-byte JSON readings every 60s (or immediately on PM2.5 spikes ≥ 3 µg/m³) using per-device P-256 X.509 certificates."
        },
        {
          "id": "mqtt",
          "label": "Managed MQTT Broker",
          "sublabel": "TLS 1.3 · QoS 1",
          "variant": "highlight",
          "detail": "Terminates mTLS at the edge, enforces per-device topic ACLs, and absorbs Wi-Fi reconnect bursts without exposing origin workers."
        },
        {
          "id": "worker",
          "label": "Ingestion Worker",
          "sublabel": "5s micro-batches",
          "detail": "Stateless Node/Go consumers validate schemas, deduplicate by (device_id, ts), and fan out writes every 5 seconds."
        }
      ]
    },
    {
      "title": "Phase 2 — Dual storage & live client push",
      "layout": "branch",
      "nodes": [
        {
          "id": "fanout",
          "label": "Validated Telemetry Batch",
          "sublabel": "Idempotent upsert + cache",
          "detail": "Splits current-state snapshots from historical time-series rows so app opens never hit disk-heavy range scans."
        },
        {
          "id": "redis-sse",
          "label": "Redis Hot State → SSE",
          "sublabel": "Live PM2.5 & fan mode",
          "variant": "highlight",
          "detail": "Serves instant current-room cards and streams real-time updates to companion apps over standard HTTP/2 Server-Sent Events."
        },
        {
          "id": "pg-ts",
          "label": "Partitioned PostgreSQL",
          "sublabel": "30-day charts & filter life",
          "detail": "Daily range partitions store 90 days of raw telemetry alongside relational user accounts, warranties, and NFC reorder records."
        }
      ],
      "footerNode": {
        "id": "dlq",
        "label": "Dead-Letter Queue (S3 Replay)",
        "sublabel": "Retained 14 days for malformed or delayed payloads",
        "variant": "dashed",
        "detail": "Captures schema mismatches or clock-skewed firmware packets so ingestion never blocks healthy devices."
      },
      "caption": "Start in a single region with queue backpressure before introducing Kafka or microservices."
    }
  ]
}
\`\`\`

### Key Design Takeaways
1. **Device → Managed MQTT Broker**: Devices publish a compact JSON payload every 60 seconds (or immediately on fan-speed changes) over TLS 1.3 with mutual device certificates.
2. **Stateless Ingestion Worker**: Batches incoming telemetry every 5 seconds into Redis (hot state) and partitioned PostgreSQL (history).
3. **Client Push via SSE**: Stream live room-air updates to active companion app sessions with Server-Sent Events—simpler to load-balance and reconnect than raw WebSockets.`,
        createdAt: step(1),
      },
      {
        id: 'long-u2',
        role: 'user',
        toolMode: 'chat',
        content: 'How should we handle offline buffering when home Wi-Fi drops overnight, and how should the companion app UI communicate sync status?',
        createdAt: step(4),
      },
      {
        id: 'long-a2',
        role: 'assistant',
        toolMode: 'chat',
        thinkingDurationMs: 2800,
        thinking: `1. Flash/SRAM budget on consumer MCUs is tight; 720 samples × ~32 bytes binary struct = ~23 KB, which fits comfortably in a fixed ring buffer.\n2. Reconnect storm prevention requires randomized backoff jitter (2–15s) plus batched idempotent flush.\n3. In the companion app UI, avoid loud red disconnect banners for brief 3 AM router reboots—use a calm sync caption and clickable inspection wireframe.`,
        content: `Home routers reboot at 3:00 AM more often than teams expect. Treat intermittent connectivity as normal operation on both firmware and UI:

- **Ring Buffer in Flash/SRAM**: Store the last **720 samples** (12 hours at 1-minute cadence) in a fixed-size circular buffer (~24 KB total).
- **Monotonic Device Sequence + Timestamp**: Tag each reading with \`seq\` and UTC epoch (synced via NTP on boot).
- **Jittered Reconnect & Chunked Flush**: When Wi-Fi returns, wait a random \`2–15s\` jitter, then flush buffered points in batches of 50 with idempotent upserts keyed on \`(device_id, recorded_at)\`.

Here is an interactive wireframe of the companion app room screen showing calm offline-sync feedback—click any region to inspect its behavior:

\`\`\`wireframe
{
  "title": "Companion App — Bedroom Air Monitor",
  "subtitle": "Click any wireframe zone to inspect live/offline UX rules.",
  "device": "mobile",
  "regions": [
    {
      "id": "wf-header",
      "label": "Room Header & Quiet Sync Caption",
      "role": "header",
      "span": "full",
      "detail": "Displays room name and a calm 'Synced 4m ago' caption. Only escalates to an actionable Wi-Fi troubleshooting prompt after 45+ minutes offline."
    },
    {
      "id": "wf-pm25",
      "label": "Current PM2.5",
      "role": "metric",
      "value": "6 µg/m³",
      "span": "half",
      "detail": "Reads instantaneously from Redis hot state over SSE. Smoothly interpolates when buffered readings backfill."
    },
    {
      "id": "wf-acoustic",
      "label": "Acoustic Mode",
      "role": "metric",
      "value": "21 dB · Sleep",
      "span": "half",
      "detail": "Optimistic UI toggle sends MQTT command QoS 1; reverts cleanly with a subtle toast only if device ACK times out after 6 seconds."
    },
    {
      "id": "wf-trend",
      "label": "24h / 7d / 30d Air Quality Chart",
      "role": "chart",
      "span": "full",
      "detail": "Renders server-downsampled buckets (~320 points max) with dotted interpolation during brief Wi-Fi gaps until the ring buffer flushes."
    },
    {
      "id": "wf-filter",
      "label": "HEPA H13 Filter Health",
      "role": "cta",
      "value": "74% · Reorder",
      "span": "full",
      "detail": "Tracks cumulative particle mass rather than calendar days alone, with one-tap NFC or in-app replacement filter checkout."
    }
  ]
}
\`\`\``,
        createdAt: step(5),
      },
      {
        id: 'long-u3',
        role: 'user',
        toolMode: 'chat',
        content:
          'Compare PostgreSQL time-series partitioning vs. TimescaleDB vs. ClickHouse for 50,000 active purifiers.',
        createdAt: step(8),
      },
      {
        id: 'long-a3',
        role: 'assistant',
        toolMode: 'chat',
        thinkingDurationMs: 3600,
        thinking: `1. Calculate write volume: 50,000 devices × 1 sample/min = 833 rows/sec ≈ 72M rows/day.\n2. Score plain Postgres partitions, TimescaleDB, and ClickHouse across operational simplicity, write throughput, storage compression, relational joins, and team velocity.\n3. Provide an interactive decision matrix so the engineering lead can shift criterion weights live and verify whether TimescaleDB stays #1.`,
        searchQueries: [
          'TimescaleDB compression ratio IoT telemetry benchmarks',
          'PostgreSQL declarative partitioning vs ClickHouse operational overhead',
        ],
        references: [
          {
            id: 'ref-a3-1',
            index: 1,
            title: 'TimescaleDB Hypertable Compression & Continuous Aggregates',
            url: 'https://docs.timescale.com/use-timescale/latest/compression/',
            domain: 'docs.timescale.com',
            snippet: 'Columnar segment compression routinely reduces IoT sensor storage by 85–92% while preserving standard SQL.',
          },
          {
            id: 'ref-a3-2',
            index: 2,
            title: 'ClickHouse MergeTree Engine for High-Volume Telemetry',
            url: 'https://clickhouse.com/docs/en/engines/table-engines/mergetree-family/mergetree',
            domain: 'clickhouse.com',
            snippet: 'Column-oriented storage optimized for analytical aggregations at hundreds of thousands of inserts per second.',
          },
          {
            id: 'ref-a3-3',
            index: 3,
            title: 'PostgreSQL Partition Management Best Practices',
            url: 'https://www.postgresql.org/docs/current/ddl-partitioning.html',
            domain: 'postgresql.org',
            snippet: 'Managing daily partitions with pg_partman and BRIN indexes for append-only sensor logs.',
          },
        ],
        content: `At 50,000 devices reporting once per minute, you write ~833 rows/sec (~72M rows/day). Adjust the weights below to match your team's priorities:

\`\`\`decision-matrix
{
  "title": "Interactive storage decision matrix",
  "subtitle": "Illustrative engineering fit scores (1–10) for a 50k-unit connected appliance fleet.",
  "maxScore": 10,
  "options": ["Plain Postgres", "TimescaleDB", "ClickHouse"],
  "criteria": [
    {
      "id": "ops",
      "label": "Operational simplicity",
      "weight": 25,
      "scores": { "Plain Postgres": 9, "TimescaleDB": 8, "ClickHouse": 5 }
    },
    {
      "id": "compression",
      "label": "Storage compression",
      "weight": 25,
      "scores": { "Plain Postgres": 5, "TimescaleDB": 9, "ClickHouse": 10 }
    },
    {
      "id": "joins",
      "label": "Relational joins & SQL ecosystem",
      "weight": 20,
      "scores": { "Plain Postgres": 10, "TimescaleDB": 10, "ClickHouse": 5 }
    },
    {
      "id": "throughput",
      "label": "Write & rollup throughput",
      "weight": 15,
      "scores": { "Plain Postgres": 7, "TimescaleDB": 9, "ClickHouse": 10 }
    },
    {
      "id": "velocity",
      "label": "Team onboarding speed",
      "weight": 15,
      "scores": { "Plain Postgres": 10, "TimescaleDB": 9, "ClickHouse": 6 }
    }
  ]
}
\`\`\`

| Dimension | Plain Postgres (Daily Partitions) | TimescaleDB (Postgres Extension) | Dedicated TSDB (ClickHouse) |
| :--- | :--- | :--- | :--- |
| **Operational Overhead** | Lowest — 1 database to back up | Low — standard SQL + auto-chunks | Medium–High — separate cluster & ETL |
| **Write Throughput** | 5k–15k rows/sec | 50k+ rows/sec with compression | 200k+ rows/sec |
| **Storage Compression** | ~85 bytes/row (~6 GB/day) | 85–92% compression (~0.6 GB/day) | 90%+ compression (~0.45 GB/day) |
| **30-Day Rollups** | Materialized hourly table via cron | Continuous aggregates built-in | Materialized views |

**Verdict**: **PostgreSQL + TimescaleDB** wins unless your team prioritizes raw multi-million-row analytics over running a single relational + time-series engine.`,
        createdAt: step(9),
      },
      {
        id: 'long-u4',
        role: 'user',
        toolMode: 'chat',
        content: 'Draft a concise API contract for the device check-in and filter-health endpoints.',
        createdAt: step(12),
      },
      {
        id: 'long-a4',
        role: 'assistant',
        toolMode: 'chat',
        content: `Keep payloads flat, explicitly versioned, and strictly bounded:

\`\`\`http
POST /v1/devices/{deviceId}/telemetry
Authorization: DeviceCert <thumbprint>
Content-Type: application/json

{
  "fw": "1.4.2",
  "samples": [
    {
      "ts": 1796241600,
      "pm25": 6,
      "vocIndex": 82,
      "fanRpm": 480,
      "noiseDb": 21,
      "mode": "sleep"
    }
  ]
}
\`\`\`

And for the companion app's filter health card:

\`\`\`http
GET /v1/devices/{deviceId}/filter-health
Authorization: Bearer <user_jwt>

200 OK
{
  "deviceId": "qa-88412",
  "remainingPercent": 74,
  "estimatedDaysLeft": 198,
  "cumulativeParticlesMg": 1420,
  "nfcReorderSku": "HEPA-H13-STD",
  "lastSyncedAt": "2026-12-02T21:45:00Z"
}
\`\`\`

Always cap \`samples\` to at most 100 items per request and reject payloads older than 14 days so corrupt clocks cannot poison partitions.`,
        createdAt: step(13),
      },
      {
        id: 'long-u5',
        role: 'user',
        toolMode: 'chat',
        content: 'What rate-limiting and authentication pattern works best for low-power IoT devices?',
        createdAt: step(16),
      },
      {
        id: 'long-a5',
        role: 'assistant',
        toolMode: 'chat',
        content: `Avoid long-lived shared API keys baked into firmware—one extracted flash dump compromises the entire fleet.

### Practical Device Auth Pattern
- **Per-Unit X.509 Certificate**: Provision a unique ECDSA P-256 keypair inside the secure element at factory test time. Authenticate via **mTLS** at the edge gateway.
- **Short-Lived Session Tokens**: If using HTTPS instead of MQTT, exchange the mTLS handshake for a 24-hour signed JWT scoped strictly to \`device:{id}\`.
- **Two-Tier Rate Limiting**:
  1. **Per-Device Bucket**: Allow 2 requests/minute steady state, burst of 15 (covers Wi-Fi reconnect backlog flushes).
  2. **Per-IP Safety Net**: Generous ceiling (e.g., 120 req/min) so apartments or offices sharing one NAT IP aren't accidentally throttled.
- **Revocation List**: Maintain a fast Redis blocklist for stolen or RMA'd serial numbers checked at the gateway.`,
        createdAt: step(17),
      },
      {
        id: 'long-u6',
        role: 'user',
        toolMode: 'chat',
        content:
          'Our frontend dashboard feels sluggish when rendering 30 days of air-quality readings. How do we optimize it and what latency improvements should we expect?',
        createdAt: step(19),
      },
      {
        id: 'long-a6',
        role: 'assistant',
        toolMode: 'chat',
        thinkingDurationMs: 2400,
        thinking: `1. 30 days × 1,440 readings/day = 43,200 points — sending raw JSON + rendering SVG path nodes stalls mobile browsers for >600ms.\n2. Compare median end-to-end load & render latency across raw Postgres scans, LTTB server downsampling, continuous aggregates, and cached hourly rollups.\n3. Present the measured benchmark distribution cleanly as a horizontal bar chart.`,
        searchQueries: [
          'LTTB time series downsampling algorithm chart performance',
          'TimescaleDB continuous aggregates query latency benchmark',
        ],
        references: [
          {
            id: 'ref-a6-1',
            index: 1,
            title: 'Downsampling Time Series for Visual Representation (LTTB)',
            url: 'https://skemman.is/handle/1946/15343',
            domain: 'skemman.is',
            snippet: 'Largest-Triangle-Three-Buckets reduces tens of thousands of sensor readings to ~350 visual points while preserving peaks.',
          },
          {
            id: 'ref-a6-2',
            index: 2,
            title: 'HTTP Caching Strategies for Immutable Time Windows',
            url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching',
            domain: 'developer.mozilla.org',
            snippet: 'Immutable completed buckets can be cached at edge or client for 1 hour, leaving only the live tail dynamic.',
          },
        ],
        content: `Thirty days of 1-minute data is **43,200 points**—shipping or SVG-rendering all of them on a 700px-wide chart guarantees main-thread jank.

\`\`\`chart-bar
{
  "title": "Median 30-day chart load & render latency",
  "subtitle": "Lower is better · milliseconds (API query + transfer + browser paint)",
  "unit": "ms",
  "lowerIsBetter": true,
  "sourceLabel": "Internal Staging Benchmark",
  "footnote": "Measured on 43,200 telemetry rows per device over 4G mobile throttling.",
  "items": [
    { "label": "Cached Rollup + Live Tail", "value": 42, "highlight": true, "note": "Completed 2-hour buckets served from edge cache; only today's delta hits Postgres." },
    { "label": "Continuous Aggregate (360 pts)", "value": 68, "note": "Pre-materialized TimescaleDB 2-hour rollups with min/avg/max envelope." },
    { "label": "Server LTTB Downsample", "value": 134, "note": "Preserves sharp cooking-smoke spikes while reducing payload by 99%." },
    { "label": "SQL time_bucket() Live Scan", "value": 248, "note": "Acceptable on warm cache but spikes under concurrent evening load." },
    { "label": "Canvas Render (Raw 43k pts)", "value": 510, "note": "Avoids SVG DOM bloat but still transfers ~1.8 MB gzipped JSON." },
    { "label": "Raw SVG Path (43,200 pts)", "value": 920, "note": "Main-thread layout jank and delayed hover tooltips on mid-range phones." }
  ]
}
\`\`\`

### Four High-Impact Fixes
1. **Server-Side Bucket Resolution**: \`24h\` → 5m buckets (~288 pts), \`7d\` → 30m (~336 pts), \`30d\` → 2h buckets with min/avg/max envelope (~360 pts).
2. **LTTB Downsampling**: Run Largest-Triangle-Three-Buckets when raw spike visibility matters.
3. **Cache Immutable Past Buckets**: Completed hourly/daily buckets never change—set \`Cache-Control: private, max-age=3600\`.
4. **Decouple Hover Tooltip State**: Memoize the chart path and update only a lightweight crosshair overlay on pointer move.`,
        createdAt: step(20),
      },
      {
        id: 'long-u7',
        role: 'user',
        toolMode: 'chat',
        content: 'Give me a realistic database migration checklist before we roll out schema v2.',
        createdAt: step(22),
      },
      {
        id: 'long-a7',
        role: 'assistant',
        toolMode: 'chat',
        content: `Use the **expand-and-contract** strategy so you never take downtime or break in-flight firmware:

1. **Snapshot & Dry Run**: Clone production metadata + 7 days of anonymized telemetry into staging; measure exact lock duration and disk headroom (keep at least 35% free).
2. **Lock & Statement Timeouts**: Wrap every DDL step with \`SET lock_timeout = '3s'\` and \`SET statement_timeout = '30s'\` so a busy partition never stalls live writes.
3. **Concurrent Indexes Only**: Always run \`CREATE INDEX CONCURRENTLY\` outside a transaction block.
4. **Backfill in Bounded Chunks**: Update historical rows in batches of 5,000 with a 100ms sleep between chunks while watching replication lag.
5. **Dual-Read Before Dropping Columns**: Deploy application code reading the new column with fallback to the old one; wait 72 hours of clean metrics before dropping legacy columns.`,
        createdAt: step(23),
      },
      {
        id: 'long-u8',
        role: 'user',
        toolMode: 'chat',
        content: "How should we structure alerting so on-call engineers don't suffer alert fatigue?",
        createdAt: step(25),
      },
      {
        id: 'long-a8',
        role: 'assistant',
        toolMode: 'chat',
        content: `Page humans **only for user-visible symptoms**, and route infrastructure warnings to daily digests.

\`\`\`chart-multi
{
  "title": "Alerting strategy capability comparison",
  "subtitle": "Illustrative operational assessment on a 1–5 scale.",
  "maxValue": 5,
  "series": [
    { "key": "speed", "label": "Detection speed", "color": "teal" },
    { "key": "signal", "label": "Signal-to-noise", "color": "indigo" },
    { "key": "clarity", "label": "Actionability", "color": "amber" }
  ],
  "rows": [
    { "label": "SLO Burn-Rate Alerts", "values": { "speed": 4, "signal": 5, "clarity": 5 } },
    { "label": "Symptom P1 + Runbook", "values": { "speed": 5, "signal": 5, "clarity": 5 } },
    { "label": "Queue Depth Warnings", "values": { "speed": 3, "signal": 4, "clarity": 4 } },
    { "label": "Static CPU Thresholds", "values": { "speed": 4, "signal": 2, "clarity": 2 } },
    { "label": "Per-Device Disconnects", "values": { "speed": 5, "signal": 1, "clarity": 1 } }
  ]
}
\`\`\`

### Alert Severity Tiers
- **Page Immediately (P1)**: Telemetry ingest < **99.0% for 5m**, companion API p99 > **1,500ms**, or fleet-wide connected count drops > 15% in 10m.
- **Slack Warning — Business Hours (P2)**: DB disk > 75%, rising DLQ depth over 30m, or OTA canary failure > 1.5%.
- **Dashboard Only (No Alert)**: Individual home Wi-Fi disconnects, brief CPU spikes < 2m, or single-device malformed packets.`,
        createdAt: step(26),
      },
      {
        id: 'long-u9',
        role: 'user',
        toolMode: 'chat',
        content: 'Estimate monthly cloud infrastructure costs at 10k, 50k, and 200k connected units.',
        createdAt: step(28),
      },
      {
        id: 'long-a9',
        role: 'assistant',
        toolMode: 'chat',
        content: `Assuming 1-minute active telemetry (compressed to ~120 bytes/msg), 90-day retention, and ~15% daily active companion app usage:

\`\`\`stats
{
  "title": "Unit economics snapshot (50,000 connected units)",
  "items": [
    { "label": "Monthly Infra", "value": "$1,750", "note": "All-in managed stack" },
    { "label": "Cost / Device", "value": "$0.035", "delta": "-33% vs 10k tier", "trend": "up" },
    { "label": "Sleep Cadence Savings", "value": "~55%", "delta": "Drops to $0.016/mo", "trend": "up" },
    { "label": "Daily Write Load", "value": "72M rows", "note": "~0.6 GB compressed" }
  ]
}
\`\`\`

| Fleet Size | MQTT / Edge Ingress | Compute (API + Workers) | Managed Postgres + Redis | Observability & Backups | Estimated Total / Mo | Cost / Device / Mo |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **10,000 units** | $95 | $140 | $210 | $75 | **$520** | $0.052 |
| **50,000 units** | $420 | $460 | $680 | $190 | **$1,750** | $0.035 |
| **200,000 units** | $1,550 | $1,380 | $2,150 | $480 | **$5,560** | $0.028 |

**Biggest cost lever**: Dropping idle sleep-mode reporting from every 60s to every 5 minutes (while keeping instant event pushes when PM2.5 changes by ≥ 3 µg/m³) trims ingress and storage bills by **~55%** with zero UX loss.`,
        createdAt: step(29),
      },
      {
        id: 'long-u10',
        role: 'user',
        toolMode: 'chat',
        content: 'Summarize our top 5 launch-blocking architecture decisions into a final sign-off checklist.',
        createdAt: step(30),
      },
      {
        id: 'long-a10',
        role: 'assistant',
        toolMode: 'chat',
        content: `Here is your **Q4 Launch Readiness Sign-Off Checklist**:

1. **Adaptive Telemetry Cadence**: Lock firmware to 60s active / 5m sleep cadence with instant delta-push and a 12-hour ring buffer for Wi-Fi drops.
2. **Per-Device mTLS Identity**: Confirm factory provisioning scripts generate unique P-256 certificates and verify certificate revocation in staging.
3. **Partitioned Postgres + Hourly Rollups**: Automate partition creation/retention (90-day raw, 2-year hourly) and verify 30-day dashboard queries stay under 80ms.
4. **Expand-and-Contract Migrations**: Enforce \`lock_timeout\` and concurrent index rules in CI before schema v2 ships.
5. **Symptom-Based P1 Runbooks**: Test a simulated broker failover and verify only actionable P1 alerts page on-call.

Once all five are signed off by firmware, backend, and SRE leads, you are clear for the November 4 early-access waitlist wave.`,
        createdAt: step(31),
      },
    ],
  };
}

export function createSeedThreads(now: number = Date.now()): ChatThread[] {
  const oneHourAgo = now - 1 * 60 * 60 * 1000;
  const twoHoursAgo = now - 2 * 60 * 60 * 1000;
  const yesterday = now - 26 * 60 * 60 * 1000;
  const threeDaysAgo = now - 3 * 24 * 60 * 60 * 1000;

  return [
    createLongSampleThread(now),
    {
      id: 'seed-ppt-launch',
      title: 'Q4 Product Launch Deck',
      projectId: 'proj-product-launch',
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
            'I created a 5-slide launch deck for the **Quiet Home Air Purifier**. Click the card below to preview slides, annotate any spot with comments, edit text directly, present full-screen, or download `.pptx`.',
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
      id: 'seed-html-landing',
      title: 'Quiet Purifier Pre-Order Page',
      projectId: 'proj-product-launch',
      createdAt: oneHourAgo - 60000,
      updatedAt: oneHourAgo,
      pinned: false,
      messages: [
        {
          id: 'seed-html-m1',
          role: 'user',
          toolMode: 'html',
          content: 'Build an interactive HTML pre-order card with finish selector and room size calculator for the Quiet Air Purifier.',
          createdAt: oneHourAgo - 60000,
        },
        {
          id: 'seed-html-m2',
          role: 'assistant',
          toolMode: 'html',
          content:
            'I built an interactive single-page **HTML prototype** with finish switching and a live room-size air-change calculator. Click below to preview, inspect the code, drop annotation pins, or download `.html`.',
          createdAt: oneHourAgo,
          artifact: {
            id: 'art-html-preorder',
            type: 'html',
            title: 'Quiet Air — Pre-Order Prototype',
            subtitle: 'Interactive HTML · Finish selector & room calculator',
            updatedAt: oneHourAgo,
            html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Quiet Air — Pre-Order</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #FAF9F7; color: #171717; line-height: 1.5; padding: 32px 20px; }
  .wrap { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #E7E5E4; border-radius: 24px; padding: 32px; }
  .eyebrow { font-size: 12px; font-weight: 600; color: #0F766E; letter-spacing: 0.04em; text-transform: uppercase; }
  h1 { font-size: 28px; letter-spacing: -0.02em; margin-top: 8px; }
  .sub { color: #57534E; font-size: 14px; margin-top: 6px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 24px; margin-top: 28px; }
  .preview { border-radius: 18px; padding: 28px; display: flex; flex-direction: column; justify-content: space-between; min-height: 220px; transition: background 0.25s ease; background: #F5F5F4; border: 1px solid #E7E5E4; }
  .unit { width: 92px; height: 132px; border-radius: 22px; margin: 12px auto; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.08), 0 14px 28px rgba(0,0,0,0.08); transition: background 0.25s ease; }
  .swatches { display: flex; gap: 10px; margin-top: 12px; }
  .swatch { padding: 7px 12px; border-radius: 999px; border: 1px solid #D6D3D1; background: #fff; font-size: 12px; font-weight: 500; cursor: pointer; }
  .swatch.active { background: #171717; color: #fff; border-color: #171717; }
  .calc { border: 1px solid #E7E5E4; border-radius: 18px; padding: 20px; background: #FAFAF9; }
  .calc label { display: flex; justify-content: space-between; font-size: 13px; font-weight: 600; margin-bottom: 10px; }
  input[type="range"] { width: 100%; accent-color: #0F766E; }
  .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 16px; }
  .stat { background: #fff; border: 1px solid #E7E5E4; border-radius: 12px; padding: 12px; }
  .stat-val { font-size: 20px; font-weight: 700; color: #0F766E; }
  .stat-lbl { font-size: 11px; color: #57534E; margin-top: 2px; }
  .cta { margin-top: 20px; width: 100%; padding: 12px 18px; border: none; border-radius: 12px; background: #171717; color: #fff; font-size: 14px; font-weight: 600; cursor: pointer; }
  .cta:hover { background: #2E2E2E; }
  .note { font-size: 12px; color: #0F766E; margin-top: 10px; min-height: 18px; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="eyebrow">Q4 Edition · Ships November 4</div>
    <h1>Quiet Home Air Purifier</h1>
    <p class="sub">Whisper-quiet 21 dB sleep mode with medical-grade H13 HEPA filtration.</p>
    <div class="grid">
      <div>
        <div class="preview" id="stage">
          <div style="font-size:12px;color:#57534E;display:flex;justify-content:space-between;">
            <span id="finishLabel">Chalk Stone</span>
            <span>$289</span>
          </div>
          <div class="unit" id="unit" style="background:#EAE6DF;"></div>
          <div style="font-size:11px;color:#78716C;text-align:center;">Anodized top grille · Washable pre-filter</div>
        </div>
        <div class="swatches" role="group" aria-label="Finish selector">
          <button class="swatch active" data-name="Chalk Stone" data-color="#EAE6DF">Chalk Stone</button>
          <button class="swatch" data-name="Sage Mist" data-color="#D7E2DC">Sage Mist</button>
          <button class="swatch" data-name="Matte Charcoal" data-color="#2E2E2E">Charcoal</button>
        </div>
      </div>
      <div class="calc">
        <label for="sqft"><span>Room size</span><span id="sqftOut">280 sq ft</span></label>
        <input id="sqft" type="range" min="120" max="600" step="20" value="280" />
        <div class="stats">
          <div class="stat">
            <div class="stat-val" id="ach">4.8x</div>
            <div class="stat-lbl">Air changes / hr</div>
          </div>
          <div class="stat">
            <div class="stat-val" id="db">21 dB</div>
            <div class="stat-lbl">Night mode noise</div>
          </div>
        </div>
        <button class="cta" id="reserveBtn">Reserve for $289</button>
        <div class="note" id="reserveNote"></div>
      </div>
    </div>
  </div>
  <script>
    const unit = document.getElementById('unit');
    const finishLabel = document.getElementById('finishLabel');
    document.querySelectorAll('.swatch').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.swatch').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        unit.style.background = btn.dataset.color;
        finishLabel.textContent = btn.dataset.name;
      });
    });
    const slider = document.getElementById('sqft');
    const sqftOut = document.getElementById('sqftOut');
    const ach = document.getElementById('ach');
    const db = document.getElementById('db');
    slider.addEventListener('input', () => {
      const sq = Number(slider.value);
      sqftOut.textContent = sq + ' sq ft';
      const changes = Math.max(2.1, (1340 / sq)).toFixed(1);
      ach.textContent = changes + 'x';
      db.textContent = sq > 420 ? '25 dB' : '21 dB';
    });
    document.getElementById('reserveBtn').addEventListener('click', () => {
      document.getElementById('reserveNote').textContent = 'Reserved ' + finishLabel.textContent + ' unit for early Q4 delivery.';
    });
  </script>
</body>
</html>`,
          },
        },
      ],
    },
    {
      id: 'seed-doc-brief',
      title: 'Team Offsite Agenda & Brief',
      projectId: 'proj-team-ops',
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
            'Your two-day offsite brief is ready in **Doc Studio**. You can highlight text to add comments, edit inline, refine with one click, or export to `.docx` and Markdown.',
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
      projectId: null,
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
            'I designed a minimalist architectural illustration in **Image Studio**. You can click on the artwork to drop annotation pins, inspect the palette, or export as `.svg` or high-resolution `.png`.',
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
