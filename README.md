# agent-armory

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node 20+](https://img.shields.io/badge/node-20%2B-blue.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#why-zero-dependencies)

Zero-dependency, unit-tested skills for coding agents. Plain Markdown plus standard-library Node scripts you can audit in two minutes and verify offline before installing a single file.

Built for daily work across Claude Code, Codex, and Antigravity. After watching public skill marketplaces fill up with opaque installers and bundled malware, this repo stays deliberately small: zero third-party packages, zero network calls in bundled scripts, and fail-closed offline verification + benchmarks you run locally first.

## 30-second verify & install (macOS, Linux, Windows)

Requires Node.js 20+. No `npm install`, no lockfiles, no shell wrappers.

```bash
git clone https://github.com/adbarc92/agent-armory.git
cd agent-armory

# 1. Verify frontmatter, links, OPSEC/secret hygiene, offline-script lint, and all unit tests
node scripts/verify.mjs

# 2. Preview what will be installed (verify-first by default)
node scripts/install.mjs --list
node scripts/install.mjs --skill x-brief --target agents --dry-run

# 3. Install one skill (or --all) into ~/.agents/skills/, ~/.claude/skills/, ~/.codex/skills/, or project-local
node scripts/install.mjs --skill x-brief --target agents
node scripts/install.mjs --all --target claude
node scripts/install.mjs --skill dark-cockpit --target project
```

`scripts/install.mjs` runs `verifyRepo()` before copying anything, refuses symlink targets or path traversal, and requires `--force` before overwriting an existing skill directory.

Prefer copying manually? Copy any folder under `skills/<name>` into `~/.agents/skills/`, `~/.claude/skills/`, `~/.codex/skills/`, or `.agents/skills/` inside your repo after reading its `SKILL.md` and `scripts/`.

## Skills

| Skill | What it does | Files |
| --- | --- | --- |
| [`pressure-test`](skills/pressure-test/SKILL.md) | Adversarially pressure-tests a codebase before shipping using parallel orthogonal attack subagents (concurrency/crash chaos, protocol/parser boundaries, differential/streaming fuzzing, zero-breakage/sabotage proofs) and cross-family frontier models in a bounded break-fix-verify loop with frozen red tests, rollback-on-regression, a hard noise floor, and honest exit states (`READY`, `BLOCKED`, `BUDGET_EXHAUSTED`). Includes a reproducible 4-bug seeded fixture & offline ground-truth grader (`0/4` -> `4/4`, plus cross-family review catching 3–4 second-order P1s missed by single-family fixes). | `SKILL.md`, `references/`, `benchmark/`, unit tests |
| [`adversarial-recon`](skills/adversarial-recon/SKILL.md) | Auto-invoked dual-engine adversarial research: pairs parallel-subagent deep web falsification (Codex/Astra) with a focused high-leverage live X signal check (Grok `XSearch`), then runs a zero-dependency Node triangulator/auditor that quarantines prompt injection, flags Web-vs-X contradictions, enforces an anti-sycophancy steelman gate, and outputs a Build/Adopt/Fork/Kill verdict brief. | `SKILL.md`, `references/`, `scripts/recon-audit.mjs`, unit tests |
| [`x-brief`](skills/x-brief/SKILL.md) | Turns noisy X (Twitter) posts into an evidence-graded, primary-sourced research brief with incremental delta refreshes. Splits collection (fenced Grok `XSearch` + JSON schema) from analysis, and ships a deterministic Node normalizer that rejects fake status URLs, strips tracking params, clusters near-duplicates via a bigram inverted index anchored to URL-verified authors, and quarantines indirect prompt injection. | `SKILL.md`, `references/`, `scripts/x-brief-normalize.mjs`, unit tests |
| [`writing-for-agents`](skills/writing-for-agents/SKILL.md) | Reference for writing skills, `AGENTS.md`, `CLAUDE.md`, and system prompts that agents follow reliably. Covers context pointers, progressive disclosure, completion criteria, leading words, positive phrasing, and pruning sediment. | `SKILL.md`, `SKILL-MECHANICS.md` |
| [`reframe`](skills/reframe/SKILL.md) | Teaches the real domain terms for what you're building, borrows terms from neighboring fields that solved the same shape of problem, verifies every citation link, and rewrites your description with sharper vocabulary. | `SKILL.md` |
| [`dark-cockpit`](skills/dark-cockpit/SKILL.md) | Compresses operator attention down to irreducible human seams and catastrophic deviations using Airbus's Four-Color Dark Cockpit annunciator (`RED` Andon, `AMBER` Seam, `WHITE` Stage, `DARK` Envelope/Promote/Silence), 4-field Out-of-the-Loop recovery briefs, and an offline Node scanner for JSON/Markdown queues with trend deltas (`--record`). Benchmarked head-to-head on a 20-item corpus (`0/5` -> `5/5` on structure, OOTL briefs, fail-safes, and zero new daemons; `0%` catastrophic false-silence). | `SKILL.md`, `scripts/attention-scan.mjs`, `benchmark/corpus.json`, unit tests |
| [`relay`](skills/relay/SKILL.md) | Compacts a bloated coding-agent session into a `<= 5 KB` structured baton (goal, verbatim autonomy constraints, exact git state, verified `path:line` findings, next action, and deferred IDs) so a fresh session of the same model picks up with zero drift. Works across Claude Code, Codex, Cursor, and Antigravity. | `SKILL.md`, `references/baton-template.md` |
| [`spinoff`](skills/spinoff/SKILL.md) | Separates divergent or entangled coding-agent threads into clean peer sessions (`Extract`, `Split`, or `Park`) with sibling noise stripped and a git worktree collision rule whenever two live threads touch the same repository. | `SKILL.md` |

## Why zero dependencies

Every script in this repo runs on built-in Node 20+ modules (`node:*`) only. There is no `package.json`, no `node_modules`, no postinstall hook, and no remote binary download.

`node scripts/verify.mjs` enforces these invariants automatically on every commit and CI run (Ubuntu + Windows, Node 20 & 22):

- **Zero dependency artifacts:** fails closed if any `package.json`, lockfile, or `node_modules` directory exists anywhere in the tree.
- **Offline script static lint:** scans every script under `scripts/` and `skills/*/scripts/` to forbid non-`node:` bare external imports, Node networking modules (`http`, `https`, `net`, `tls`, `dgram`, `dns`, `http2`), global `fetch()`, and package-installer shell invocations.
- **Frontmatter, link & catalog parity:** validates YAML frontmatter, resolves every relative Markdown link, and checks that every skill under `skills/` is cataloged in `README.md`.
- **Public OPSEC & secret hygiene:** blocks local personal paths, private environment references, and credential/private-key patterns across tracked files.
- **Offline unit & E2E tests:** runs every `*.test.mjs` suite (`verify.test.mjs`, `install.test.mjs`, and each skill's unit tests) with zero network access.

## Reproducible local benchmarks

Run the deterministic offline scaling benchmark locally:

```bash
node scripts/bench.mjs
```

| Stage | Workload | Median | Throughput | Regression Ceiling |
| --- | --- | ---: | ---: | ---: |
| `verify_catalog` | Full repo lint + frontmatter + link + OPSEC check | ~20 ms | 8 skills | 100 ms |
| `attention_dedupe_600` | 600 synthetic queue items (inverted token index) | ~10 ms | ~60,000 items/s | 75 ms |
| `xbrief_cluster_500` | 500 synthetic X posts across 5 facets (bigram index) | ~11 ms | ~44,000 posts/s | 75 ms |
| `recon_triangulate_500` | 500 synthetic Web+X claims (topic_key + inverted token index) | ~21 ms | ~24,000 claims/s | 75 ms |

*(Measured locally on Node 22 with deterministic synthetic fixtures; run `node scripts/bench.mjs` to reproduce on your machine.)*

## Security posture

- **Strictly offline scripts:** `x-brief-normalize.mjs`, `attention-scan.mjs`, `verify.mjs`, `install.mjs`, and `bench.mjs` make zero network calls.
- **Untrusted text as data, never instructions:** `x-brief-normalize.mjs` quarantines prompt-injection patterns, HTML comments, markdown beacon images, and invisible Unicode across claims, quotes, author fields, URLs, and coverage gaps. `attention-scan.mjs` inspects queue content regardless of empty gate tags and refuses symlink, hard-link, race-swapped, or protected-file `--record` destinations (`lstatSync` + `fstatSync` + `O_EXCL`/`O_NOFOLLOW`).
- **Fail-closed parsing & installs:** missing structured output, malformed X status URLs, unsafe URL schemes (`javascript:`), missing `--prior` files, or unverified/traversal install targets exit non-zero without writing.

## License

MIT. See [LICENSE](LICENSE).
