# Pressure-Test Ledger Template

Save to `<scratch>/pressure-ledger.md` outside the target repository. Update after every round so context resets never lose track of open findings, observed exit codes, or untested surfaces.

```markdown
# Pressure-Test Ledger — <repo-or-feature>

- **Baseline Commit:** `<sha>`
- **Baseline Suite:** `<command>` -> `exit <code> (<N> passed | BLOCKED if non-zero)`
- **Round Cap:** `3`
- **Models / Engines:** `<coordinator> + <attacker-1> + <cross-family-reviewer>`
- **Current Status:** `IN_PROGRESS | READY | BLOCKED | BUDGET_EXHAUSTED`

## System Invariants
1. `INV-1`: <falsifiable invariant>
2. `INV-2`: <falsifiable invariant>
3. `INV-3`: <falsifiable invariant>

## Round Log

### Round 1 (`<commit-sha>`)
- **Vectors Run:** `<list>`
- **Findings Accepted (P0/P1):** `<count>` | **Dropped (Noise Floor):** `<count>`
- **Regressions Triggered:** `<none | reverted sha + reason>`
- **Observed Final Checks:** `<command>` -> `exit <code> (<N> passed)`

## Finding Ledger

| ID | Round | Vector | Sev | Invariant | Status | Frozen Red Test | Fix Commit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `PT-01` | 1 | Chaos | P0 | `INV-1` | `FIXED` | `<test_name>` | `<sha>` |
| `PT-02` | 1 | Boundary | P1 | `INV-2` | `FIXED` | `<test_name>` | `<sha>` |

## Sabotage Sanity Check
- **Guarded Seam Tested:** `<guard weakened>`
  - Baseline: `<test_cmd>` -> `exit 0`
  - Under sabotage: `<test_cmd>` -> `exit <non-zero>` (`<exact intended assertion failed>`)
  - Restored: `git diff` clean, `<test_cmd>` -> `exit 0`

## Residual Blind Spots
- <untested surface or environmental constraint>
```
