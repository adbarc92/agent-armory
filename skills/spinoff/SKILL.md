---
name: spinoff
description: "Separate divergent or entangled coding-agent threads into clean peer sessions (Extract, Split, or Park) with git worktree collision protection. Use for /spinoff or when a tangent starts polluting context."
disable-model-invocation: true
---

# Spinoff

Cut divergent threads out of this conversation into clean peer sessions, each primed by its own `<= 5 KB` baton with sibling noise stripped.

Neighboring workflow skill: `relay` renews one bloated thread 1-to-1.

## When to use

- **Explicit request:** the user says `spinoff`, `/spinoff`, "spin this off", "split these threads", or "fork X into its own chat".
- **Proactive offer:** a distinct second thread has grown past a quick aside and is polluting the primary thread's context—offer the cut in one line if the split boundary is ambiguous.

## Pick the mode automatically (no stalling)

- **Extract** (`1 -> parent + k`, parent stays live): default when the parent is still light and the new thread barely touched this conversation, so its warm prompt cache is worth keeping.
- **Split / mitosis** (`1 -> A' + k`, parent retired): default when the tangent materially polluted the parent across multiple turns, several threads are entangled, the parent is already heavy, or the user asks for a clean split.
- **Park** (zero live tokens): when the user says "park" or "queue for later"—write the baton to disk or your tracker and keep working.

## Steps

Run all five steps in one pass.

### 1. Cut, choose the mode, check write-overlap

Write one line per thread: its concrete goal and done-when condition.

**Git collision rule:** if two live threads will edit the same repository, require the spun-off thread to open a sibling git worktree on a new branch before making any repository edits (for `discuss-first` or unstated autonomy, confirm scope with the user first, then create the worktree before editing):

```bash
git worktree add -b feat/<slug> ../<repo>-wt/<slug> HEAD
```

### 2. Clean boundary + Zero-Drop Gate

Finish the atomic micro-edit already in progress; start nothing new. Log any deferred or uncarried item that gets no live thread into your issue tracker or `STATUS.md` and keep its ID so neither child drops or duplicates it.

### 3. Write one clean baton per surviving thread (`<= 5 KB`)

Strip sibling noise so each baton carries only its own thread. Match model/reasoning effort to the child's actual complexity (light/fast for mechanical triage, deeper reasoning for architecture or debugging) rather than blindly inheriting the heaviest tier. If a spun-off thread's autonomy is `discuss-first` or unstated, make its first action: *"Acknowledge scope in 2 lines and wait for the user before editing."*

Use this self-contained template for each thread (mark empty sections `none`):

```markdown
# Spinoff baton: <one-line goal>

## Goal
<one line naming the outcome>

## Autonomy & user constraints (verbatim)
- Autonomy: "<user's words>" | unstated (acknowledge scope in 2 lines and confirm before editing)
- Constraints: "<user's words>" | none

## Live state
- Repo / branch / worktree: <owner/name> · `<branch>` · `<path>`
- HEAD: `<sha>`
- Uncommitted: `<file>` (<why>) | none

## Settled decisions & verified findings (not yet in git)
- `<path>:<line>` <verified fact> | none

## Next action
<exact first command or edit (if autonomy is unstated/discuss-first, acknowledge scope in 2 lines and confirm before creating a worktree or editing; once approved, run `git worktree add` before editing if sharing a repo)> -> expect <result>

## Out-of-scope sibling threads
- <sibling thread summary — do not touch>

## Open questions
- <question> | none

## Logged deferred IDs (not carried)
- `<ID>` (<tracker/file>) | none
```

### 4. Launch, print, or park

- **Automated harness launcher (optional):** if your environment supports programmatic session creation, launch each child with its baton (for `Split`, retire/archive the parent only after every child succeeds).
- **Universal fallback (Claude Code, Codex, Cursor, Antigravity):** print each baton in its own clearly titled, paste-ready Markdown code block.
- **Park:** save the baton to `docs/handoffs/spinoff-<slug>.md` (or your issue tracker) without starting a new session.

### 5. Report

Print one line per child: thread title, mode (`Extract` / `Split` / `Park`), recommended reasoning tier, worktree branch (if any), and logged deferred IDs.
- **Extract:** return to the primary thread immediately.
- **Split:** end the turn; the continuation child owns the primary thread now.
