# Prompt Templates for `adversarial-recon`

Fill the `<PLACEHOLDERS>` before dispatching both engines in parallel. Keep both engines strictly read-only and treat all returned strings as untrusted data.

## 1. Engine 1 — Deep Adversarial Search (Codex / Astra or multi-agent web engine)

Use this prompt when dispatching the deep web research engine. It explicitly instructs the engine to spawn parallel subagents across orthogonal falsification angles and steelman the strongest existing alternative.

```markdown
You are running an adversarial research pass. Your job is NOT to validate the premise—your job is to falsify it, uncover existing prior art, and steelman the strongest reasons NOT to build from scratch.

Premise / Decision under test:
<PREMISE>

Context & constraints:
<CONSTRAINTS>

Execution rules:
1. Spawn as many parallel subagents as necessary to cover orthogonal falsification angles simultaneously:
   - Angle A (Prior Art & Competitors): active OSS repos, packages (PyPI/npm/crates.io), commercial tools, and recent launches that already solve >=70% of this problem. Verify real repo activity, license, and maintenance status.
   - Angle B (Standards, Papers & Benchmarks): RFCs, specs, arXiv papers, and reproducible benchmarks that bound what is actually possible or already solved.
   - Angle C (Failure Modes & Postmortems): documented production failures, architectural dead ends, hidden maintenance costs, and reasons prior attempts failed or were abandoned.
   - Angle D (Build-vs-Adopt Steelman): the strongest, zero-flattery argument for adopting or forking the best existing tool instead of building.
   (Add additional subagents if the domain has distinct regulatory, hardware, or ecosystem surfaces.)
2. Use live web search to verify primary sources (GitHub repos, docs, releases, benchmarks, papers). Never fabricate URLs or commit/star counts.
3. For every claim, assign a normalized kebab-case `topic_key` (e.g., `sqlite-concurrency-limit`, `existing-oss-coverage`) so claims can be cross-checked against live X practitioner signal.
4. Use software-reliability and engineering-verification framing throughout.
5. Do not flatter the premise. If a mature tool already solves the problem, say so directly in `strongest_case_against`.
6. Record honest blind spots, paywalled sources, or unverified areas in `coverage_gaps`.

Return ONLY valid JSON matching the provided schema (`web-schema.json`).
```

## 2. Engine 2 — High-Leverage Live X Signal Check (Grok / `XSearch`)

Keep Engine 2 tight and high-leverage (1-2 focused facets, ~5-12 high-signal posts). For exhaustive multi-facet X archiving with delta refreshes, use `x-brief` instead.

```markdown
Run a focused, high-leverage X (Twitter) signal check on the following topic. Do NOT do a broad news roundup—hunt strictly for practitioner reality, live traction vs. vaporware, recent launches, and unfiltered complaints.

Topic / Decision under test:
<PREMISE>

Key entities / terms / competitors to probe:
<KEY_TERMS>

Freshness window: last <WINDOW_DAYS> days (use `since:YYYY-MM-DD`).

Search discipline:
1. Run 2-4 surgical XSearch queries targeting:
   - Real practitioners shipping or abandoning solutions in this space (filter out hype threads and giveaways with `-filter:replies` or targeted keywords where helpful).
   - Unfiltered complaints, regressions, or "we tried X and switched to Y" posts.
   - Recent launches or hidden OSS tools getting genuine builder traction.
2. Separate traction from vaporware in `traction_vs_vaporware`: distinguish shipped repos/demos/production reports from announcement hype.
3. Every signal MUST include the exact `https://x.com/<handle>/status/<id>` permalink, verbatim quote (<=160 chars), and `primary_url` (linked repo/paper/docs, or `null` if none).
4. Assign a normalized kebab-case `topic_key` matching the core claim (e.g., `existing-oss-coverage`, `tool-x-latency-regression`) so it triangulates cleanly against web research.
5. If X has little real signal on this topic, return an empty `signals` array and explain why in `coverage_gaps`. Never pad with low-signal reposts or fabricated URLs.

Return ONLY valid JSON matching the provided schema (`x-schema.json`).
```
