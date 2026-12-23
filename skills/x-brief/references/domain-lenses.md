# Domain lenses

A lens is data: it changes the window, sources, facets, anchors, and noise traps. The pipeline in `SKILL.md` stays the same for every lens.

## At a glance

| Lens | Default window | Primary-source targets | `M` / `P` anchors | `S` / `U` anchors |
| --- | --- | --- | --- | --- |
| `ai-ml` | 90 days | GitHub repos and releases, arXiv, model cards, official docs and changelogs, eval configs | `M`: repo maintainers, paper authors, lab staff on their own release. `P`: engineers posting configs, benchmark logs, production numbers | `S`: newsletters, aggregator and thread-summary accounts. `U`: vendor marketing, anonymous leakers, engagement farms |
| `science` | 180 days | arXiv / bioRxiv / medRxiv, DOI journal pages, data and code deposits, institutional releases | `M`: paper authors, lab PIs. `P`: in-field researchers who replicate or reanalyze | `S`: science journalists, explainer accounts. `U`: press-release hype, quote-card accounts, out-of-field commentators |
| `trends` | 30 days | Platform data and official stats, surveys with published methodology, original creator posts, first-hand reporting | `M`: official platform or company accounts, the originating creator. `P`: analysts sharing data or dashboards | `S`: trend newsletters, reaction accounts. `U`: anonymous viral posts, bot-amplified accounts |
| `custom` | User-set (fallback 90 days) | Define 2-3 artifact types before harvesting | Define who counts as `M` and `P` for the field | Define `S` / `U` relays for the field |

## Facet recipes

Pick 2-4 facets; the first three cover most topics. Each angle becomes one Grok facet run.

### `ai-ml`

1. **Primary artifacts & benchmarks:** exact model, library, or flag names plus `github.com` / `arxiv.org`, eval numbers, release notes.
2. **Practitioner / production reports:** "in production", configs, throughput and latency, cost, migration write-ups.
3. **Dissent & failure modes:** regressions, "worse than", broken outputs, reproduction failures, eval contamination.
4. **Tooling & integration (optional):** framework adapters, serving stacks, version compatibility.

Noise traps: benchmark screenshots with no config, leaderboard-only claims, "X is dead" hype, course and giveaway spam, reposts of week-old announcements.

### `science`

1. **Preprints & papers:** arXiv / DOI identifiers, author threads walking through results.
2. **Replication & reanalysis:** independent labs, null results, data-sharing threads.
3. **Dissent & methodological critique:** statistics, controls, sample size, retractions.
4. **Field context (optional):** prior results the new claim builds on or contradicts.

Noise traps: preprint treated as settled, "breakthrough" press cycles, pop-science reposts, out-of-field hot takes.

### `trends`

1. **Origin & data:** the first posts, official stats, measurable signals (counts, rankings, survey results).
2. **Spread & practitioner read:** analysts, marketers, or creators explaining mechanics with numbers.
3. **Dissent & counter-signal:** "already fading", astroturf or bot evidence, regional or demographic limits.

Noise traps: engagement bait, bot amplification, one viral post presented as a trend, recycled memes.

### `custom`

Write the row above first (window, artifact types, anchors), then take the three default facets: primary artifacts, practitioner reports, dissent. Add one field-specific facet when the topic has a distinct sub-community.
