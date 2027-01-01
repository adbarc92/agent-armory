# Orthogonal Attack Vectors for `pressure-test`

Pick 2–5 vectors that match the target codebase. Give each subagent **one** vector, the system's invariants/contracts, and a strict mandate to produce executable failing tests rather than prose commentary.

## Vector 1 — Concurrency, Crash & State Chaos

Target: databases, caches, lock files, quotas/budgets, journals, key rotation, multi-process CLIs, background workers.

Probes to write:
- **Multi-process storm:** spawn `8–16` real OS processes (not just in-process threads) contending on the same SQLite DB, lock file, or quota ledger simultaneously. Assert exact conservation (`total_spent <= cap`, zero lost updates, zero panics).
- **Kill-mid-flight durability:** terminate the process immediately after an acknowledged write/tool call and assert durable state (receipts, journals, WAL checkpoints) survives intact on restart.
- **Single-use & replay races:** race `N` processes claiming the same single-use token, approval file, or idempotency key; assert `exactly_one` succeeds and `N - 1` fail closed.
- **Clock jumps & boundary windows:** test exact expiry timestamps (`now == expires_at`), nanosecond skew, backwards clock jumps, and rolling-window edges.
- **Corrupted state recovery:** truncate or flip bytes in journals, lock files, or disposable caches; assert security ledgers **fail closed** while disposable indexes **self-heal**.

## Vector 2 — Protocol, Parser & Boundary Torture

Target: HTTP/JSON-RPC/MCP servers, CLI parsers, multipart/form encoders, schema validators, path/URL sanitizers.

Probes to write:
- **Exact limit vs. `limit + 1`:** test payload caps at `MAX` (must succeed, including framing/delimiters) and `MAX + 1` (must fail closed in O(1) memory).
- **Adversarial framing:** unterminated lines at EOF, oversized lines followed by valid requests (recovery only after delimiter), invalid UTF-8 sequences, NUL bytes, empty `204 No Content` replies.
- **Parser differentials & smuggling:** duplicate JSON keys, colliding bracket/delimiter form keys, percent-encoded path traversal (`%2f`, `%2e%2e`, backslashes), URL-decoded method overrides, attached/bundled CLI flags (`-c`, `--eval`).
- **Numeric & type edges:** `0`, `-1`, `INT_MAX`, `u64::MAX`, NaN/Inf, floats where integers are required, `null`/`[]` where objects are required, overflow in `div_ceil` or TTL timestamp arithmetic.
- **Pre-mutation validation:** verify malformed inputs are rejected *before* claiming quotas, opening locks, or mutating durable state.

## Vector 3 — Differential & Streaming Equivalence

Target: streaming parsers, redactors, compressors, codecs, incremental indexers, state machines.

Probes to write:
- **Chunk-schedule fuzzing:** feed the same payload across fixed prime/boundary chunk sizes (`[1, 2, 3, 5, 7, 13, 63, 64, 65, 511, 4095, 4096, 4097]`) plus deterministic seeded pseudo-random splits.
- **Byte-for-byte differential oracle:** assert streaming output equals batch/reference output byte-for-byte, with bounded internal buffer carry.
- **Multi-encoding & UTF-8 boundary splits:** split multi-byte UTF-8 characters (`2/3/4`-byte code points), malformed continuation bytes, hex, base64 (standard/URL-safe/no-pad), UTF-16LE, and upper/lower percent-encoding directly across forced-flush boundaries.

## Vector 4 — Zero-Breakage, Invariants & Sabotage

Target: security boundaries, read-only importers, rollback paths, installer/CLI tools, policy gates.

Probes to write:
- **Bit-for-bit preservation:** hash a fixture directory before and after a read-only scan or a rolled-back operation; assert zero bytes changed and zero stray files left behind.
- **Static / AST non-mutation proofs:** assert restricted modules never import forbidden network/filesystem/global-config APIs.
- **Error-path rollback:** inject I/O failures (read-only dir, missing target, symlink/reparse point, stat error) mid-operation and assert previously valid keys, files, or claims are preserved untouched.
- **Causally verified sabotage check:** run the target test to confirm it passes initially, temporarily weaken one critical guard in the implementation, verify the *specific intended assertion* fails (not a compile error or unrelated test), unconditionally revert the sabotage, and rerun the test to confirm it returns to green. Record all four observed states in the ledger.

## Vector 5 — Cross-Family Blind Review

Target: any security-critical diff, new protocol boundary, or round-N fix commit.

Rules:
- Dispatch a **different model family** than the author/fixer (e.g., Codex/Astra reviewing Claude or Gemini changes, or vice versa) in read-only mode.
- Prompt template:

```markdown
You are a hostile, read-only adversarial reviewer from an independent model family.
Your job is NOT to summarize or praise this code—your job is to break it.

Invariants under test:
<INVARIANTS>

Target scope (git diff / files):
<SCOPE>

Rules:
1. Hunt exclusively for P0/P1 defects: invariant violations, race conditions, rollback/error-path bugs, parser/encoding bypasses, resource exhaustion, or weakened tests.
2. Ignore style, naming, and hypothetical issues without a concrete trigger path.
3. For every finding, provide: exact `path:line`, broken invariant, concrete step-by-step trigger/reproducer, and severity (`P0` or `P1`).
4. Inspect error paths and cleanup/rollback code inside recent fixes—regressions hide there most often.
5. If you find nothing above the noise floor after checking every invariant, output `NO_FINDING` and list the exact files and invariants checked.
```
