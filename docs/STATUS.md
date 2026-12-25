# Agent Armory — Project Status

> Canonical living status (budget <= 6 KB, last 3 sessions).

## State summary

- **Updated:** 2026-12-25
- **Branch:** `main` (public polish release)
- **Docs:** [`README.md`](../README.md) · [`docs/ROADMAP.md`](ROADMAP.md) · [`docs/work-graph.json`](work-graph.json) ([`docs/work-graph.md`](work-graph.md))
- **Shipped skills (`4`):**
  - [`dark-cockpit`](../skills/dark-cockpit/SKILL.md) — attention compression & offline queue scanner (`attention-scan.mjs`, inverted token index, 6 tests)
  - [`reframe`](../skills/reframe/SKILL.md) — first-principles problem reframing
  - [`writing-for-agents`](../skills/writing-for-agents/SKILL.md) — agent-facing documentation standards
  - [`x-brief`](../skills/x-brief/SKILL.md) — structured X evidence synthesis & normalizer (`x-brief-normalize.mjs`, bigram inverted index, 8 tests)
- **Verification & Benchmarks:** `node scripts/verify.mjs` enforces zero-dependency hygiene (no `package.json`/lockfiles), valid skill frontmatter, README catalog parity, zero broken relative links, generic personal-path + secret-pattern hygiene, regex-literal-aware static offline-script lint across `scripts/` and `skills/*/scripts/`, and runs all `26` offline unit & E2E tests (`verify.test.mjs`, `install.test.mjs`, skill tests). `node scripts/bench.mjs` enforces deterministic scaling ceilings (`attention_dedupe_600 <= 75 ms`, `xbrief_cluster_500 <= 75 ms`, `verify_catalog <= 100 ms`).

## Next steps

1. Curate and port additional zero-dependency, unit-tested public skills onto `main` (`AA-NEXT-SKILLS`).
2. Keep `node scripts/verify.mjs` and `node scripts/bench.mjs` green on Ubuntu and Windows across Node 20 and Node 22.

## Session log

### 2026-12-25 — Public OSS Polish, Verify-First Installer & Scaling Optimization
- **Progress:** Eliminated O(N^2) clustering/dedupe cliffs in `attention-scan.mjs` (`236.89 ms -> ~10 ms`, **~24x**) and `x-brief-normalize.mjs` (`97.13 ms -> ~11 ms`, **~8.7x**) via inverted indexes; shipped zero-dependency cross-platform verify-first installer `scripts/install.mjs` + `scripts/install.test.mjs` with pre-flight validation, ancestor symlink guards, and staged atomic overwrites; hardened `scripts/verify.mjs` with regex-literal-aware comment stripping, generic personal-path + secret-pattern gates, README catalog parity, and recursive offline-script lint; added deterministic `scripts/bench.mjs` oracle wired into CI; polished `README.md`.
- **Verification:** `node scripts/verify.mjs` (`26/26` pass, `0` skipped) and `node scripts/bench.mjs` (all 3 ceilings green).

### 2026-12-25 — Offline Skill-Lint CI Tests, Status & Work Graph
- **Branch:** `feat/m3-status-graph-and-lint-tests`
- **Progress:** Exported `verifyRepo()` from `scripts/verify.mjs`, added static offline-script lint (blocking non-`node:` bare imports, Node network modules, `fetch()`, and package-installer commands), added `scripts/verify.test.mjs` fail-closed unit test suite, and added `docs/STATUS.md`, `docs/ROADMAP.md`, and `docs/work-graph.json` / `docs/work-graph.md`.
- **Verification:** `node scripts/verify.mjs` (all checks + unit tests passing).

### 2026-12-24 — Initial Public Skills & Dark Cockpit Scanner (`#1`)
- **Branch:** `main` (`af04729`)
- **Progress:** Published `dark-cockpit`, `reframe`, `writing-for-agents`, and `x-brief` with zero-dependency CI verifier.
