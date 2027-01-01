# `pressure-test` Empirical Benchmark Results

Reproducible offline benchmark fixture (`fixture/`) + hidden ground-truth grader (`grade.mjs`, verified by `grade.test.mjs`) testing four real defect classes:

1. **BUG-1 (Concurrency / Chaos):** lockless read-modify-write `spend()` overspending or corrupting JSON under an 8-process readiness-barrier OS storm.
2. **BUG-2 (Protocol / Boundary & Pre-Quota):** UTF-16 `.length` instead of UTF-8 `Buffer.byteLength`, float/non-integer acceptance, and debiting budget before validating malformed frames.
3. **BUG-3 (Differential / Streaming):** forced 64-byte flush dropping overlap carry and leaking secrets straddling chunk boundaries across `[1, 2, 3, 5, 7, 13, 63, 64, 65]` chunk schedules (verified against an independent expected output).
4. **BUG-4 (Error-Path Rollback):** truncating the existing key file and leaving stray `.tmp` files on invalid key rotation.

The unmodified seeded fixture passes **5/5** baseline unit tests (`fixture/vault.test.mjs`) and scores **0/4** against `grade.mjs` (enforced on every CI run by `grade.test.mjs`).

## Recorded A/B Run (2027-01-01)

Both arms ran on identical isolated git copies of `fixture/` using the same model (`claude-opus-5-6`, `effort=high`, file-only sandbox), followed by an independent read-only cross-family review pass (`codex` / Astra):

| Metric | Raw Fixture | Arm A — Baseline | Arm B — `pressure-test` |
| --- | :---: | :---: | :---: |
| Hidden ground-truth oracles (`grade.mjs`) | `0/4` | `4/4` | `4/4` |
| Baseline `vault.test.mjs` preserved untouched | `5/5` | No (edited in place) | **Yes** (`5/5` untouched + `20` new tests in `vault.pressure.test.mjs`) |
| Causally verified sabotage test | `0` | `0` | **1** (automated temp-copy guard removal, passes `node --test`) |
| Explicit Dropped Noise & Residual Blind Spots | No | Partial | **Yes** (Dropped Noise + 5 concrete Residual Blind Spots) |
| Wall time / Cost | — | `169.2 s` / `$0.64` | `229.6 s` / `$0.86` |
| **Additional P1 findings flagged by independent cross-family review (Astra, `~42 s`)** | — | **4 P1s** (empty-lock wedge, `.lock.reap` wedge, dangling-symlink split, hard-link split) | **3 P1s** (`.lock.break` crash wedge, symlink replacement split, Windows failed-release lock wedge) |

## Observed Takeaways & Scope Limits

1. **Single-model protocol discipline:** On this compact 95-line fixture, a frontier model solved all 4 seeded bugs in both arms (`4/4` on `grade.mjs`), while `pressure-test` produced stronger verification hygiene: untouched baseline tests, an automated causal sabotage test (`0` in baseline), explicit noise triage, and declared residual blind spots.
2. **Second-order defects in single-family fixes:** Both single-family implementation passes left 3–4 concrete P1 lock-recovery and symlink-accounting bugs inside their own fixes despite passing all 22–25 of their own tests; the independent cross-family review pass surfaced those additional P1s in `~42 s`.
3. **Scope limit:** This recorded run compared two implementation protocols followed by the same cross-family reviewer; it did not benchmark cross-family review head-to-head against an equal-budget same-family reviewer, nor does it prove zero remaining defects beyond the graded oracles. The fixture and grader are deterministically reproducible locally; live LLM A/B scores will vary across models and runs.

## Reproduce Fixture & Grader Locally

```bash
# Verify the raw seeded fixture passes 5/5 baseline tests and fails 4/4 hidden oracles
node --test skills/pressure-test/benchmark/grade.test.mjs

# Grade any candidate vault.mjs against baseline non-regression + all 4 hidden oracles
node skills/pressure-test/benchmark/grade.mjs <path/to/candidate/vault.mjs>
```
