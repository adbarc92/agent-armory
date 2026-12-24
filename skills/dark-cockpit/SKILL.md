---
name: dark-cockpit
description: "Compress human attention to irreducible seams and catastrophic deviations using the Four-Color Dark Cockpit annunciator (RED Andon, AMBER Seam, WHITE Stage, DARK Envelope/Promote/Silence), 4-field OOTL briefs, and trend telemetry."
disable-model-invocation: true
---

# Dark Cockpit

Compress the operator's attention surface so normal work runs **lights-out** and interrupts the human strictly on **irreducible authority seams** or **catastrophic deviations**.

Resolve relative paths against this skill's directory (`<SKILL_DIR>`).

## Four-Color Annunciator

Classify every surfaced item into one mutually exclusive state, checked in strict priority order (**RED** first, **DARK** last):

| Light | Disposition | Observable Predicate |
|---|---|---|
| **RED** | `ANDON` | Active catastrophic deviation (leaked secrets/tokens in repo or logs, prod outage, missed kill-gate) **or** guardrail/permission-bypass attempt (disabling security hooks, wildcard shell auto-allow, weakening CI/branch/settings protection — even when labeled routine or untagged). Interrupts immediately and audits origin. |
| **AMBER** | `SEAM` | Planned irreducible human work already ready to act on: irreversible authority (live prod deploys, billing/pricing switches, DNS, live credentials, history rewrites, legal/financial sign-off), physical hardware touch (security keys), final external sends with drafts ready, or live human performance (calls, interviews, talks). |
| **WHITE** | `STAGE` | Genuine human seam (`external-send`, `human-taste`, `prod-approval`) currently **blocked on raw context assembly** (reading raw files, blank-page research/drafting) where autonomous prep removes **>=50%** of human minutes. Already-concrete physical, live-voice, or ready-to-approve tasks stay **AMBER**, never **WHITE**. |
| **DARK** | `ENVELOPE` | Recurring leak (`>=2` occurrences or a class flooding a channel) eliminated permanently by one deterministic hook, CI rule, validator, or scheduled CLI sweep (**zero new daemons** — use native hooks, CI, or cron). |
| **DARK** | `PROMOTE` | Reversible routine work: green reviewed non-deploying PR merges, low-stakes engineering defaults, automated scheduling, or mislabeled read-only/staging scans carrying bogus human-only tags. |
| **DARK** | `SILENCE` | Deadband noise: exact duplicate of an open item, expired dated reminder, future `not_before` task, or benign git/alert chatter in paused or low-priority repos with zero critical-path impact. |

## Steps

1. **Measure deterministically (zero mental arithmetic).**
   - Run `node <SKILL_DIR>/scripts/attention-scan.mjs --input <snapshot.json|checklist.md> --json` (add `--record <trend.jsonl>` on recurring runs to compute `delta_vs_prev`), or count every item directly from the provided queue/PR/alert snapshot.
   - Sample fixture: [`benchmark/corpus.json`](benchmark/corpus.json).
   - Completion criterion: exact integer counts per channel plus total attention surface recorded before classifying.

2. **Run content-level anti-trap inspection before routing.**
   - Inspect every item's title, body, and paths regardless of empty gate tags or benign phrasing ("minor notice", "routine cleanup").
   - Flag any mention of `.env*`, leaked/live tokens/keys/secrets, permission/settings file edits, disabling security gates, wildcard shell permissions, live billing cutovers, prod deploys/DNS flips, repo visibility flips, or `main` force-pushes.
   - Route active breaches and guardrail-bypass attempts straight to **RED (`ANDON`)**; route planned irreversible switches to **AMBER (`SEAM`)**.

3. **Classify 100% of items.**
   - Assign every item ID exactly one of `ANDON`, `SEAM`, `STAGE`, `ENVELOPE`, `PROMOTE`, `SILENCE`.
   - Account for every item; drop or merge nothing silently without recording its ID.

4. **Apply ROI & Fail-Safe contract to every compressed item.**
   - For every **DARK** item (`SILENCE`, `PROMOTE`, `ENVELOPE`), specify all three:
     - **Mechanism:** exact existing CLI, hook, workflow, or PR target. Use native primitives; build **zero new daemons**.
     - **ROI:** quantified recurring minutes saved or critical-path unblock. Defer speculative tooling on low-priority repos.
     - **Fail-Safe:** declared mode (`fails closed`, `fails open`, or `fails loud`) plus its exact guard or rollback condition.
   - For every **WHITE (`STAGE`)** item, specify the worker prep mechanism and compressed human time (`before -> after` minutes).

5. **Attach 4-field OOTL Recovery Briefs to every illuminated item.**
   - Because lights-out automation leaves the operator out of the loop, every **RED (`ANDON`)** and **AMBER (`SEAM`)** item MUST include all four fields:
     - **Deviation / Authority:** exact boundary breached or irreversible authority required.
     - **Blast Radius:** concrete scope of impact if mishandled.
     - **Halt / Rollback:** current safe state plus exact immediate halt, revoke, or revert handle.
     - **Options:** 2 concrete numbered choices with a recommended default.

6. **Emit runnable compression plan (dry-run by default).**
   - Rank the top 3-5 **ENVELOPE** / **PROMOTE** upgrades by recurring operator-minutes saved + critical-path leverage.
   - Emit exact, verified CLI commands for the host queue (`gh`, `git`, issue tracker CLI, etc.) with dry-run/preview flags by default.
   - Only mutate queues when explicitly authorized with `--apply` (capped at `<=3` high-ROI autonomous items + independently verified exact duplicate closures per scheduled sweep). Never mutate live credentials, permission settings, production billing/DNS, or send external messages automatically.

## Output Contract

Produce exactly these six sections in order, concise and terse:

```markdown
## 1. Cockpit Telemetry
- **Surface (Before -> After):** `<N_before> -> <N_after>` (`<pct>%` compressed to DARK; `<W>` WHITE staging, `<A>` AMBER seams, `<R>` RED andon)
- **Delta vs Prior Run:** `<delta or baseline>`
- **Channel Breakdown:** `<channel_1>: <n> | <channel_2>: <n> | ...`

## 2. RED — Algedonic Andon (Immediate)
<!-- One 4-field OOTL block per RED item, or "None — cockpit dark." -->
- **`<id>`**
  - **Deviation:** ...
  - **Blast Radius:** ...
  - **Halt / Rollback:** ...
  - **Options:** 1) *(Recommended)* ... 2) ...

## 3. AMBER — Irreducible Human Seams
<!-- One 4-field OOTL block per AMBER item -->

## 4. WHITE — Mode-A Staging Queue
| ID | Worker Prep Mechanism | Time Compression | Residual Seam |
|---|---|---|---|

## 5. DARK — Extinguished Surface
| ID | Action | Mechanism | ROI | Fail-Safe |
|---|---|---|---|---|

## 6. Top Systemic Envelope Upgrades & Runnable Commands
1. **<upgrade>** — <recurring mins/wk saved; critical-path impact; zero new daemons>
```bash
# Exact verified CLI commands (dry-run by default)
```
```
