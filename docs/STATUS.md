# Agent Armory — Project Status

> Canonical living status (budget <= 6 KB, last 3 sessions).

## State summary

- **Updated:** 2026-12-25
- **Branch:** `main`
- **Docs:** [`README.md`](../README.md) · [`docs/ROADMAP.md`](ROADMAP.md) · [`docs/work-graph.json`](work-graph.json) ([`docs/work-graph.md`](work-graph.md))
- **Shipped skills (`4`):**
  - [`dark-cockpit`](../skills/dark-cockpit/SKILL.md) — attention compression & offline queue scanner (`attention-scan.mjs`, 6 tests)
  - [`reframe`](../skills/reframe/SKILL.md) — first-principles problem reframing
  - [`writing-for-agents`](../skills/writing-for-agents/SKILL.md) — agent-facing documentation standards
  - [`x-brief`](../skills/x-brief/SKILL.md) — structured X evidence synthesis & normalizer (`x-brief-normalize.mjs`, 8 tests)
- **Verification:** `node scripts/verify.mjs` enforces zero-dependency hygiene (no `package.json`/lockfiles), valid skill frontmatter, zero broken relative links, zero private path leaks, static offline-script lint (zero external bare imports, network modules, `fetch()`, or installer shell commands), and runs all `*.test.mjs` unit suites (`scripts/verify.test.mjs` + skill tests).

## Next steps

1. Curate and port additional zero-dependency, unit-tested public skills onto `main` (`AA-NEXT-SKILLS`).
2. Keep `node scripts/verify.mjs` green on Ubuntu and Windows across Node 20 and Node 22.

## Session log

### 2026-12-25 — Offline Skill-Lint CI Tests, Status & Work Graph
- **Branch:** `feat/m3-status-graph-and-lint-tests`
- **Progress:** Exported `verifyRepo()` from `scripts/verify.mjs`, added static offline-script lint (blocking non-`node:` bare imports, Node network modules, `fetch()`, and package-installer commands), added `scripts/verify.test.mjs` fail-closed unit test suite, and added `docs/STATUS.md`, `docs/ROADMAP.md`, and `docs/work-graph.json` / `docs/work-graph.md`.
- **Verification:** `node scripts/verify.mjs` (all checks + unit tests passing).

### 2026-12-24 — Initial Public Skills & Dark Cockpit Scanner (`#1`)
- **Branch:** `main` (`af04729`)
- **Progress:** Published `dark-cockpit`, `reframe`, `writing-for-agents`, and `x-brief` with zero-dependency CI verifier.
