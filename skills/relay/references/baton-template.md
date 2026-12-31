# Baton template

The baton is the successor session's first prompt. Keep it at most **5 KB** so the fresh session starts light and focused.

## Field rules

- **Goal:** one line naming the outcome, not the activity.
- **Autonomy & user constraints:** the user's own words, quoted verbatim: mode (`autonomous` / `checkpoint-each` / `discuss-first`), scope limits, things to ask about first. If the user never stated autonomy, write `unstated`, add a confirm question under *Open questions*, and make confirming it the successor's first action.
- **Live state:** facts a cold reader can check with one command:
  - repo, branch, worktree path, HEAD SHA (`git rev-parse --short HEAD`)
  - uncommitted files (`git status --short`), each with why it is still uncommitted
  - active detached background jobs: job ID, purpose, and done-signal
- **Settled decisions & verified findings:** only what was settled in conversation and is not yet in git. Write each finding as `path:line` plus a one-line fact you verified this session. Link decision records instead of restating them.
- **Next action:** one exact command or edit, plus its expected result.
- **Open questions:** every unsettled decision, phrased as a question. Mark any default you proceeded under as *unconfirmed*. Write `none` only when nothing is open.
- **Logged deferred IDs (not carried):** every issue/task ID from the Zero-Drop Gate with its location, so the successor leaves those items alone.

Leave out narration of what you did (`git log` has it), raw logs, file dumps, and anything already in `AGENTS.md` or `CLAUDE.md`.

## Template

```markdown
# Relay baton: <one-line goal>

## Goal
<one line>

## Autonomy & user constraints (verbatim)
- Autonomy: "<user's words>" | unstated (see Open questions)
- Constraints: "<user's words>" | none

## Live state
- Repo / branch / worktree: <owner/name> · `<branch>` · `<path>`
- HEAD: `<sha>`
- Uncommitted: `<file>` (<why>) | none
- Background jobs: `<job_id>` (<what>; done when <signal>) | none

## Settled decisions & verified findings (not yet in git)
- `<path>:<line>` <verified fact>
- <decision> (record: <link>) | none

## Next action
<exact command or edit> -> expect <result>

## Open questions
- <question> (default in use: <x>, unconfirmed) | none

## Logged deferred IDs (not carried)
- `<ID>` (<tracker/file>) | none
```
