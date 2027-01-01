---
name: pressure-test
description: "Adversarially pressure-test a codebase before shipping using parallel orthogonal attack subagents (chaos/concurrency, protocol boundaries, differential/streaming fuzzing, invariant/sabotage checks) and cross-family frontier models in a bounded break-fix-verify loop until clean."
---

# Pressure Test

Pound on a codebase from orthogonal angles with parallel subagents and cross-family frontier models until something breaks, lock each failure as a **frozen red** test, fix it without regressing prior behavior, and iterate until an independent clean pass proves readiness.

Resolve relative paths against this skill's directory (`<SKILL_DIR>`). Keep scratch ledgers and attacker briefs outside the target repository (`<scratch>`).

## Core invariants

- **Spec-first, blind-to-implementation tests:** Derive adversarial tests from contracts, specs, threat models, and invariants before reading the implementation under test. Seeing faulty code biases test generation toward tautological assertions that mirror the bug.
- **Executable oracles over prose:** Pair cross-family model diversity with deterministic, runnable stress/chaos/differential tests. Multiple copies of the same model repeat the same blind spot; even distinct model families correlate unless grounded in executable failure.
- **Hard noise floor:** Only findings that violate a concrete invariant, security boundary, durability guarantee, or protocol contract with a deterministic reproducer (or concrete exploit trace) enter the fix queue. Drop style nits, theoretical speculation, and impossible triggers.
- **Frozen red & rollback-on-regression:** Lock every valid finding as a failing test (or runnable deterministic check) and checkpoint those test files *before* patching. The fixer keeps all existing and newly locked assertions intact. If a patch breaks any previously passing test, immediately **rollback only the implementation changes** (preserving the frozen red tests) and retry cleanly instead of layering patch-on-patch.
- **Honest exit states (precedence `BLOCKED` > `READY` > `BUDGET_EXHAUSTED`):** Distinguish `BLOCKED` (failed baseline, unresolved P0/P1, unreproducible P0/P1, or regression loop), `READY` (clean final cross-family + executable pass with verified sabotage check), and `BUDGET_EXHAUSTED` (round cap reached without a clean `READY` pass). Never report budget exhaustion as clean.

## 1. Define the contract surface & baseline

1. Record the target repo's current baseline (`HEAD` SHA and full test/lint command output). If the baseline fails or a required dependency is unavailable, record the actual exit code in the ledger and stop immediately with **`BLOCKED`**.
2. Extract 3–6 **falsifiable system invariants** from docs, schemas, threat models, and public interfaces (e.g., spend caps never exceeded across N processes; streaming output matches batch byte-for-byte; rollback leaves disk bit-for-bit identical; malformed input fails closed without mutating state).
3. Initialize `<scratch>/pressure-ledger.md` from [`references/ledger-template.md`](references/ledger-template.md) and set a hard **round cap** (default: `3` rounds).

Done when: baseline passes with exit `0` (otherwise exit `BLOCKED`), invariants are written down, and the ledger exists outside the repo.

## 2. Fan out orthogonal attack vectors in parallel

Select the attack vectors that match the codebase's real risk surfaces (from [`references/attack-vectors.md`](references/attack-vectors.md)) and dispatch them **concurrently** across independent subagents and distinct model families:

1. **Concurrency, Crash & State Chaos** — multi-process contention, lock races, mid-flight kills, clock jumps, partial-write corruption.
2. **Protocol, Parser & Boundary Torture** — exact limit vs. `limit + 1`, malformed UTF-8/framing, duplicate keys, numeric overflow, encoding smuggling, pre-quota validation.
3. **Differential & Streaming Equivalence** — prime/boundary chunk-schedule fuzzing (`1, 2, 3, 5, 7, 13, 63, 64, 65, 511, 4095, 4096, 4097` + seeded splits) asserted byte-for-byte against a batch or reference oracle.
4. **Zero-Breakage, Invariants & Sabotage** — static/AST non-mutation proofs, bit-for-bit rollback/read-only preservation, and sabotage checks (temporarily weaken a guard and prove the suite goes red).
5. **Cross-Family Blind Review** — read-only adversarial audit of the diff or critical seams by a **different model family** than the author/fixer (e.g., Codex/Astra reviewing Claude/Gemini code, or vice versa).

Feed each attacker the **invariants and public contracts** first; isolate each attacker to its single vector so findings do not collapse into generic review prose.

Done when: every selected vector has returned either a concrete failing reproducer / P0–P1 exploit trace or an explicit `NO_FINDING` with exact surfaces exercised.

## 3. Triage against the noise floor & lock frozen red oracles

1. Screen every finding against the **noise floor**:
   - **P0 (Blocker):** security boundary bypass, data loss/corruption, crash durability failure, unbounded resource exhaustion, or broken core invariant.
   - **P1 (High):** race condition, silent wrong output, protocol/parser edge failure, or missing rollback/recovery on error paths.
   - **P2 (Medium):** bounded edge-case hardening worth tracking if cheap.
   - **Dropped:** style nits, speculative "what-if" prose without a trigger, or unreachable states.
2. Convert every accepted P0/P1 finding into a **deterministic failing test** (or runnable deterministic check command that exits non-zero on the bug and `0` once fixed), verify it fails for the exact reported reason (**frozen red**), and checkpoint those test files separately before editing implementation code. If a P0/P1 finding cannot be reproduced deterministically, stop and escalate it as **`BLOCKED`** rather than waiving the red gate.
3. Record every finding ID, severity, vector, and red check command in `<scratch>/pressure-ledger.md`.

Done when: every accepted P0/P1 finding has a runnable failing check checkpointed and logged in the ledger (or any unreproducible P0/P1 is escalated as `BLOCKED`).

## 4. Fix in isolation with rollback-on-regression

1. Patch the root cause for the open P0/P1 findings while keeping all existing and newly checkpointed **frozen red** assertions intact.
2. Run the full test suite, linters, and any performance checks.
3. **Rollback-on-regression gate:** if any previously passing test fails, revert **only the implementation changes** back to the last green implementation state (preserving the checkpointed frozen red tests) and re-attempt from a clean diagnosis rather than stacking compensating hacks.
4. **Churn circuit breaker:** if a round grows the diff substantially without retiring a P0/P1 finding, stop and escalate as `BLOCKED`.
5. Commit the green round (code + permanent regression checks) and update `<scratch>/pressure-ledger.md` with observed command exit codes.

Done when: all frozen red checks turn green, zero prior tests regress, and the ledger records observed passing exit codes.

## 5. Re-attack until clean convergence or cap

1. Dispatch a **fresh cross-family verification pass** focused specifically on the new fixes, failure/rollback paths introduced in Step 4, and any adjacent seams.
2. Repeat Steps 2–4 until one stopping condition fires, evaluated in strict precedence (`BLOCKED` > `READY` > `BUDGET_EXHAUSTED`):
   - **`BLOCKED`:** the baseline failed, an accepted P0/P1 cannot be reproduced or resolved cleanly, a regression loop repeats, or a fix requires an architectural/product decision.
   - **`READY`:** a full cross-family + executable pass finds **zero new P0/P1 issues**, all stress/regression suites pass, and a causally verified sabotage sanity check (initial pass -> targeted assertion failure on weakened guard -> clean revert -> passing rerun) confirms the tests catch regressions.
   - **`BUDGET_EXHAUSTED`:** the hard round cap (`3`) is reached without establishing `READY` or `BLOCKED` (including when the final capped round found and fixed P0/P1 bugs, leaving no budget for an independent clean verification round). Stop immediately; never exceed the cap.

Done when: a single explicit exit state (`BLOCKED`, `READY`, or `BUDGET_EXHAUSTED`) is declared with evidence.

## Output contract

Return a concise pressure-test report with these five sections in order:

1. **Verdict:** `READY` | `BLOCKED` | `BUDGET_EXHAUSTED` — rounds completed, models/engines used, and observed exit codes.
2. **Defects Found & Locked:** compact table of `ID | Round | Vector | Severity | Root Cause | Permanent Regression Test`.
3. **Verification Matrix:** exact commands run on the final commit (unit, chaos/concurrency, boundary/fuzz, lint, sabotage/mutation) and their observed pass/fail counts.
4. **Dropped Noise:** count and one-line summary of findings rejected by the noise floor (proves triage discipline).
5. **Residual Blind Spots:** untested surfaces, environmental limits (e.g., OS-specific locks, live external APIs), or open P2 items.
