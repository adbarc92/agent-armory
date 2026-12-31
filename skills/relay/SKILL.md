---
name: relay
description: "Compact a bloated coding-agent session into a <=5 KB structured baton so a fresh session picks up with zero drift. Use for /relay or when the user asks to relay a session."
disable-model-invocation: true
---

# Relay

**Relay** passes this session's *baton* to a fresh successor session (1-to-1 same-thread renewal) so you drop accumulated context noise without losing decisions, git state, or the exact next step.

Neighboring workflow skills: [`spinoff`](../spinoff/SKILL.md) separates divergent or entangled threads into peer sessions (`Extract`, `Split`, or `Park`).

## When to run

Run `relay` only when:
- **Explicit user request:** the user says `relay`, `/relay`, or "relay this session".
- **Explicit harness checkpoint:** an automated/headless run emits a context-checkpoint directive.

Never relay or archive an active interactive chat on your own initiative, regardless of token or step count. Keep serving the user until they ask to relay.

The *baton* is the successor's only memory of this session: anything left out is gone. Once triggered, run all five steps in one pass without pausing.

## 1. Reach a clean boundary

Finish the atomic micro-edit or fast check already in progress, and start nothing new. Settle live async work:
- **In-session subagents and commands:** wait for them to finish and collect their outputs now.
- **Detached background jobs:** copy each job ID, what it is doing, and its done-signal into the baton.
- **Unstarted long commands:** do not launch them mid-relay; carry them as the baton's *Next action*.

*Done when:* no edit is half-applied, every in-session command has returned, and every detached job is listed by ID.

## 2. Log uncarried items (Zero-Drop Gate)

Inventory every open item this session surfaced that the successor's active baton will not carry: side bugs, deferred refactors, open questions, or follow-up tasks. Record each one where it will not be lost (your repo's issue tracker, `TODO`/`STATUS.md`, or task ledger) and copy every logged ID into the baton so the successor leaves them alone.

*Done when:* every inventoried item is either inside the baton's active scope or recorded with an ID in the baton.

## 3. Compact context into the baton (`<= 5 KB`)

Fill every section of [`references/baton-template.md`](references/baton-template.md) (mark empty sections `none`):
- **Goal:** one line naming the concrete outcome, not the activity.
- **Autonomy & user constraints (verbatim):** quote the user's own words on scope and approval boundaries. If unstated, write `unstated` and make confirming it the successor's first action.
- **Live state:** facts a cold reader can verify with one command (repo, branch, worktree path, `git rev-parse --short HEAD`, `git status --short` with why each file is uncommitted, detached job IDs).
- **Settled decisions & verified findings (not yet in git):** `path:line` + one-line verified fact; link decision docs instead of restating them.
- **Next action:** one exact command or edit plus its expected result.
- **Open questions** and **Logged deferred IDs**.

Leave out narration of what you already did (`git log` has it), raw logs, and rules already present in `AGENTS.md` / `CLAUDE.md`. Optionally save a durable copy to `docs/handoffs/<YYYY-MM-DD>-<slug>.md` if the repo tracks handoffs.

*Done when:* the baton is at most 5 KB and every template section is filled or marked `none`.

## 4. Hand off to a fresh session

- **Automated harness launcher (optional):** if your environment provides a session-relay CLI or API, invoke it with the baton file to open a fresh session of the same model and archive/close the old one only after creation succeeds.
- **Universal fallback (works in Claude Code, Codex, Cursor, Antigravity, or any chat harness):** print the complete baton inside one clean, paste-ready Markdown code block so the user can open a fresh session and paste it as turn 1.

*Done when:* the successor session is launched or the paste-ready baton is printed.

## 5. Confirm and stop

Print a 2–3 line receipt: the baton location (or paste-ready confirmation), any deferred item IDs logged in Step 2, and that this session is ready to close. End the turn.
