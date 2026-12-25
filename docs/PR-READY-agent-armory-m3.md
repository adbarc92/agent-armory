# PR-READY: `agent-armory` M3 (`feat/m3-status-graph-and-lint-tests`)

- **Worktree:** `E:\MajorProjects\CURRENT\agent-armory-wt\m3-status-graph-and-lint-tests`
- **Branch:** `feat/m3-status-graph-and-lint-tests` -> `main`
- **PR Title:** `feat(m3): status, work-graph, offline script lint, and verify unit tests`

## Summary
- Exported testable `verifyRepo(rootDir)` from `scripts/verify.mjs` while keeping CLI execution intact.
- Added static offline-script lint across `skills/*/scripts/*.{mjs,js,cjs}`: blocks external bare imports, forbidden Node network modules (`http`/`https`/`net`/`tls`/`dgram`/`dns`/`dns/promises`/`http2`), global `fetch()`, package-manager/network installer shell commands (both string and `execFile`/`spawn` arg arrays), recursive nested dependency manifests/lockfiles, and missing skill tests.
- Added fail-closed `scripts/verify.test.mjs` unit test suite (`21/21` total tests passing).
- Added `docs/STATUS.md`, `docs/ROADMAP.md`, `docs/work-graph.json`, and `docs/work-graph.md` with zero private environment leaks.

## Verification
- `node scripts/verify.mjs`: **PASS** (`4` skills verified, `0` broken links, `0` dependency files, `21/21` tests pass, exit `0`)
- `workgraph check docs/work-graph.json`: **green** (`1 open nodes · 1 waves · conflicts: 0`, exit `0`)
- Cross-family review (`codex` / `gpt-6.3-astra`, 3 rounds): all Round 1–3 blocking findings resolved (recursive dep scan, lexical comment stripping, multiline imports/re-exports, relative-only allowlist, `dns/promises`, arg-based installers, skill-test guard, regex grouping).

## Known Limits (Non-Blocking)
- `lintSkillScript()` scans regexes over comment-stripped text rather than a full JS AST; harmless instructional string literals containing `npm install` or `fetch()` would trigger a false positive by design (fail-closed).
