# PR-READY: `agent-armory` Public OSS Launch Polish

- **Branch:** `feat/surge-ab4-public-polish` -> `main` (base `origin/main` `d6222d1`)
- **PR Title:** `feat(public): verify-first installer, hardened OPSEC/script lint, and O(N) script benchmarks`

## Summary
- **Verify-First Cross-Platform Installer (`scripts/install.mjs` + `scripts/install.test.mjs`):** Zero-dependency Node ESM installer (`--list`, `--skill <name>`, `--all`, `--target agents|claude|codex|project`, `--dest`, `--dry-run`, `--force`, `--json`) that runs `verifyRepo()` before writing any bytes, pre-flight validates all targets to guarantee zero partial installs, enforces bounded symlink guards (macOS `/var`/`/tmp` compatible), uses `O_EXCL|O_NOFOLLOW` file writes, and stages `--force` overwrites atomically.
- **O(N) Scaling Optimizations (`attention-scan.mjs`, `x-brief-normalize.mjs`) & Offline Benchmark Oracle (`scripts/bench.mjs`):**
  - Replaced O(N^2) duplicate detection in `skills/dark-cockpit/scripts/attention-scan.mjs` with an inverted token index (**236.89 ms -> 8.28 ms, 28.6x speedup**, `72,464 items/s`, bit-identical fingerprint + 300-trial fuzz equivalence).
  - Replaced O(N^2) near-duplicate clustering in `skills/x-brief/scripts/x-brief-normalize.mjs` with a bigram inverted index (**97.13 ms -> 19.52 ms, 5.0x speedup**, `25,613 posts/s`, bit-identical fingerprint + 300-trial fuzz equivalence).
  - Added deterministic `scripts/bench.mjs` oracle wired into `.github/workflows/ci.yml`.
- **Hardened Public OPSEC, Secret & Offline-Script Gates (`scripts/verify.mjs` + `scripts/verify.test.mjs`):**
  - Removed all private repo/workspace identifiers from public `scripts/verify.mjs`; enforced strictly generic personal-path detection (Windows `Users`, macOS `/Users/`, Linux `/home/`, `file:///` URIs, backtick inline code) and secret/private-key pattern detection.
  - Upgraded `stripJsComments()` with JS regex-literal lexing + unclosed block-comment fail-closed checks (closing a live regex-literal bypass).
  - Added README catalog parity verification, recursive `scripts/` offline-script linting, and `scripts/verify.mjs` import/fetch self-audit.
- **Docs & Developer Adoption (`README.md`, `docs/STATUS.md`, `docs/ROADMAP.md`, `docs/work-graph.*`):** Added 30-second cross-platform verify-and-install quickstart, reproducible local benchmark table, and synced roadmap/status/work-graph.

## Verification
- `node scripts/verify.mjs`: **PASS** (`4` skills verified, `0` broken links, `0` dependency files, `26/26` unit & E2E tests pass, `0` skipped, exit `0`)
- `node scripts/bench.mjs`: **PASS** (`verify_catalog: 23.24 ms <= 100 ms`, `attention_dedupe_600: 8.28 ms <= 75 ms`, `xbrief_cluster_500: 19.52 ms <= 75 ms`, exact correctness fingerprint)
- Fresh-context adversarial pre-review + public OPSEC audit (2 rounds): all P0/P1/P2 findings resolved and verified.
