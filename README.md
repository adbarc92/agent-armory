# agent-armory

Zero-dependency, unit-tested skills for coding agents. Plain Markdown plus standard-library Node scripts you can read in two minutes.

I built these for my own daily work across Claude Code, Codex, and Antigravity. After watching thousands of fake skills poison public skill marketplaces with bundled malware, I wanted a small public repo with zero third-party packages, no opaque installers, and tests you can run offline before you trust a single line.

## Skills

| Skill | What it does | Files |
| --- | --- | --- |
| [`x-brief`](skills/x-brief/SKILL.md) | Turns noisy X (Twitter) posts into an evidence-graded, primary-sourced research brief with incremental delta refreshes. Splits collection (fenced Grok `XSearch` + JSON schema) from analysis, and ships a deterministic Node normalizer that rejects fake status URLs, strips tracking params, clusters near-duplicates by URL-verified author, and quarantines indirect prompt injection. | `SKILL.md`, `references/`, `scripts/x-brief-normalize.mjs`, unit tests |
| [`writing-for-agents`](skills/writing-for-agents/SKILL.md) | Reference for writing skills, `AGENTS.md`, `CLAUDE.md`, and system prompts that agents follow reliably. Covers context pointers, progressive disclosure, completion criteria, leading words, positive phrasing, and pruning sediment. | `SKILL.md`, `SKILL-MECHANICS.md` |
| [`reframe`](skills/reframe/SKILL.md) | Teaches the real domain terms for what you're building, borrows terms from neighboring fields that solved the same shape of problem, verifies every citation link, and rewrites your description with sharper vocabulary. | `SKILL.md` |
| [`dark-cockpit`](skills/dark-cockpit/SKILL.md) | Compresses operator attention down to irreducible human seams and catastrophic deviations using Airbus's Four-Color Dark Cockpit annunciator (`RED` Andon, `AMBER` Seam, `WHITE` Stage, `DARK` Envelope/Promote/Silence), 4-field Out-of-the-Loop recovery briefs, and an offline Node scanner for JSON/Markdown queues with trend deltas (`--record`). Benchmarked head-to-head on a 20-item corpus (`0/5` -> `5/5` on structure, OOTL briefs, fail-safes, and zero new daemons; `0%` catastrophic false-silence). | `SKILL.md`, `scripts/attention-scan.mjs`, `benchmark/corpus.json`, unit tests |

## Why zero dependencies

Every script in this repo runs on built-in Node 20+ modules only. There is no `package.json` dependency tree, no postinstall script, and no remote binary download.

Before installing anything, run the full check locally:

```bash
node scripts/verify.mjs
```

That validates every skill's frontmatter, checks that relative Markdown links resolve, verifies there are no hidden third-party installs, and runs every unit test.

## Install

Copy any skill folder into your agent's skills directory, or symlink it from a local clone.

```bash
git clone https://github.com/adbarc92/agent-armory.git
cd agent-armory
node scripts/verify.mjs
```

Copy a single skill (for example `x-brief`):

- **Cross-agent (`~/.agents/skills/`):**
  ```bash
  cp -r skills/x-brief ~/.agents/skills/x-brief
  ```
- **Claude Code (`~/.claude/skills/`):**
  ```bash
  cp -r skills/x-brief ~/.claude/skills/x-brief
  ```
- **Project-local:** copy into `.agents/skills/` or `.claude/skills/` inside your repo.

Read the `SKILL.md` and any files in `scripts/` before you add a skill to your setup.

## Security posture

- No network calls inside bundled scripts. `x-brief-normalize.mjs` and `attention-scan.mjs` run strictly offline on local JSON and Markdown files.
- Untrusted text is treated as data, never instructions. `x-brief-normalize.mjs` screens claims, quotes, author fields, URLs, and coverage gaps for prompt injection patterns, HTML comments, markdown beacon images, and invisible Unicode characters; `attention-scan.mjs` inspects queue content regardless of empty gate tags and refuses symlink or protected-file `--record` destinations (`lstatSync` + exclusive `ax` create).
- Fail-closed parsing: missing structured output, malformed X status URLs, unsafe URL schemes (`javascript:`), or missing `--prior` files exit non-zero or get rejected cleanly.

## License

MIT. See [LICENSE](LICENSE).
