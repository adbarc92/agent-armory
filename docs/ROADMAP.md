# Agent Armory — Roadmap

## Shipped
- **AA-V1-SKILLS:** Initial 4 MIT zero-dependency, unit-tested skills (`dark-cockpit`, `reframe`, `writing-for-agents`, `x-brief`) and baseline `scripts/verify.mjs` CI workflow.
- **AA-LINT-CI:** Testable `verifyRepo()` export, static offline-script lint (blocking non-`node:` imports, network modules, `fetch()`, and installer commands), fail-closed `scripts/verify.test.mjs`, plus `docs/STATUS.md` and `docs/work-graph.json`.
- **AA-PUBLIC-POLISH:** Verify-first cross-platform installer (`scripts/install.mjs`), inverted-index O(N) script optimizations + deterministic offline scaling benchmark (`scripts/bench.mjs`) in CI, regex-literal-aware offline script lint, README catalog parity, and generic personal-path + secret-pattern hygiene.

## Next
- **AA-NEXT-SKILLS:** Publish the next batch of zero-dependency, unit-tested skills with offline fixtures and zero private environment coupling.
