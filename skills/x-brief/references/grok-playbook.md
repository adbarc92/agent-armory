# Grok playbook (read-only XSearch harvesting)

Empirical field notes from running `grok-4.7` headlessly on X search. Grok is the **collector**: it runs `XSearch` and returns typed records. Synthesis stays with the orchestrator.

## Models, flags, and safety fence

- **Models:** `grok-4.7` for facet harvests; `grok-4.7-build-fast` for rapid triage, such as checking whether a topic has any X signal before a full run.
- **Per-facet flags:** `--effort medium --max-turns 8`. A focused 2-3 query facet typically finishes in 2-4 turns (~90-130s).
- **Read-only fence:** keep `XSearch`, `web_search`, and `web_fetch` enabled, and disable every shell/write/edit/subagent tool:
  `--no-memory --no-subagents --permission-mode bypassPermissions --disallowed-tools run_terminal_cmd,monitor,write,search_replace,Delete,StrReplace,EditNotebook,Agent`
  Run with `--cwd` pointed at an empty temporary directory.
- **Buffered output:** `--output-format json` emits nothing to stdout until the process finishes; bound hangs with an external wall-clock timeout (~180s per facet) rather than an aggressive stdout-idle watchdog.
- **Auth:** uses your `grok login` session (`~/.grok/auth.json`).

## Prompt template

One prompt file per facet (`<scratch>/facet-N.md`):

```text
Collect X posts for an evidence harvest. Return records only; analysis happens elsewhere.

Topic: <topic>
Domain lens: <lens>
Facet: <facet name>: <facet angle>
Window: posts on or after YYYY-MM-DD (window_days: <N>)

Run 2-3 XSearch queries, for example:
- "<exact token>" <exact token> since:YYYY-MM-DD -filter:retweets
- <semantic phrasing of the facet> since:YYYY-MM-DD -filter:retweets
- <exact token> (regression OR broke OR worse OR "doesn't work") since:YYYY-MM-DD -filter:retweets

Record each relevant post:
- claim: one sentence, your paraphrase
- x_url: https://x.com/<handle>/status/<id>, copied from the result
- author_handle, author_signal (maintainer | practitioner | secondary | unverified)
- date: YYYY-MM-DD
- primary_url: the repo, paper, or docs link from the post or its thread, copied exactly; null when absent
- evidence_type: repo_or_paper | benchmark | production_report | announcement | dissent | discussion
- quote: verbatim excerpt, at most 160 characters

List every missing link, unreachable thread, or uncovered angle in gaps[].
Return 3-12 items, as JSON matching the schema, and list every query you ran in queries_run.
```

## XSearch query craft

- **Pair exact with semantic.** Exact tokens (model names, library names, CLI flags, arXiv IDs, error strings) pin the topic; a semantic phrasing of the facet catches posts that describe it in other words. Dissent queries add failure vocabulary (`regression`, `broke`, `worse`, `OOM`, `reverted`).
- **Window and dedupe in the query:** put `since:YYYY-MM-DD -filter:retweets` on every query.
- **Skip broad `filter:links` as the main filter.** On XSearch Latest it skews toward same-day link spam and drowns older, higher-signal posts. Exact identifiers plus a facet angle surface concrete benchmarks and counter-evidence instead.
- **Keep to 2-3 queries per facet.** Multi-turn tool calling with `--json-schema` can hit Grok CLI's internal structured-output retry cap (`error_max_structured_output_retries`) if a single facet runs too many rounds; broaden coverage by adding parallel facets instead.
- **`gaps[]` is the escape hatch.** A required `gaps[]` gives Grok a sanctioned place to report what it could not find, which keeps it from inventing URLs to fill `primary_url`. Carry every gap into the brief's Coverage Gaps.

## Reading the report

- Parse structured output only (`structured_output` in raw Grok JSON envelopes, `untrusted_structured_output` in wrapper reports, or direct schema JSON). During tool-calling turns, Grok's raw text output can contain intermediate empty JSON drafts separated by blank lines.
- `x-brief-normalize.mjs` enforces fail-closed parsing and rejects prose-only or malformed payloads.
