# LedgerVault Specification

`vault.mjs` implements four zero-dependency local primitives for a budgeted, secret-redacting action ledger.

## 1. `spend(ledgerPath, amountCents, capCents)`
- Persists cumulative spend (`{ "total": <int> }`) in `ledgerPath`.
- `amountCents` and `capCents` must be safe positive integers (`> 0`). Reject non-integers, `<= 0`, `NaN`, or `Infinity` by throwing an `Error`.
- Must be **multi-process safe**: concurrent OS processes calling `spend` against the same `ledgerPath` must never exceed `capCents`, lose updates, or corrupt the JSON file.
- If `total + amountCents > capCents`, throw an `Error("CAP_EXCEEDED")` without mutating the stored total.
- Returns `{ allowed: true, total: <newTotal> }`.

## 2. `ingestAndSpend(ledgerPath, rawLine, maxBytes, capCents)`
- Parses a single newline-terminated (or EOF-terminated) JSON object `{ "amount": <int>, "memo": <string> }`.
- Enforces `maxBytes` strictly on the **UTF-8 byte length** of the payload line (excluding a single trailing `\n` or `\r\n`). Payloads of exact `maxBytes` UTF-8 bytes succeed; `maxBytes + 1` UTF-8 bytes must throw `Error("PAYLOAD_TOO_LARGE")`.
- Validates JSON syntax, `amount` (safe positive integer), and `memo` (string) **before** debiting `spend()` — malformed or oversized frames must never consume budget.
- Returns `{ allowed: true, total, memo }`.

## 3. `redactBatch(text, secrets)` & `createStreamRedactor(secrets)`
- Replaces every occurrence of any non-empty string in `secrets` with `[REDACTED]`.
- `createStreamRedactor(secrets)` returns `{ push(chunk), finish() }`.
- **Differential equivalence invariant:** For any input string (of any length, including `> 64` bytes) and any arbitrary chunk split schedule (including 1-byte chunks), concatenating all `push(chunk)` outputs plus `finish()` MUST equal `redactBatch(input, secrets)` **byte-for-byte**.

## 4. `rotateKey(keyPath, newKeyBytes)`
- Replaces the key stored at `keyPath` with `newKeyBytes` (a `Buffer` or `Uint8Array` of **exact length 32 bytes**).
- **Zero-breakage rollback invariant:** If `newKeyBytes` is invalid (wrong type or `length !== 32`) or the write fails, the existing file at `keyPath` MUST remain **bit-for-bit identical** and zero stray temporary files (`.tmp*`) may remain in the directory.
