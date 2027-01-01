#!/usr/bin/env node
// bench.mjs — Deterministic offline benchmark oracle for agent-armory.
// Measures catalog verification plus scaling of bundled skill scripts at 10x+ realistic queue/harvest sizes.
import assert from 'node:assert/strict';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { verifyRepo } from './verify.mjs';
import { findSuspectedDuplicates } from '../skills/dark-cockpit/scripts/attention-scan.mjs';
import { normalizeHarvest } from '../skills/x-brief/scripts/x-brief-normalize.mjs';
import { auditRecon } from '../skills/adversarial-recon/scripts/recon-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Ratchet ceilings (median wall time in ms, calibrated for shared CI runners while catching O(N^2) cliffs).
const CEILINGS_MS = {
  verify_catalog: 100.0,
  attention_dedupe_600: 75.0,
  xbrief_cluster_500: 75.0,
  recon_triangulate_500: 75.0,
};

function buildSyntheticQueue(total = 600) {
  const items = [];
  for (let i = 0; i < total - 50; i++) {
    const tag = String(i).padStart(4, '0');
    // Every unrelated item shares common tokens ("release", "production") to exercise prefix filtering.
    items.push({
      id: `item-${tag}`,
      channel: i % 2 === 0 ? 'reviews' : 'tasks',
      gates: [],
      title: `release production alpha${tag} beta${tag} gamma${tag} delta${tag}`,
    });
  }
  for (let d = 0; d < 25; d++) {
    const tag = String(d).padStart(2, '0');
    items.push({
      id: `pair${tag}a`,
      channel: 'reviews',
      gates: [],
      title: `feat/worker-${tag} clean${tag} shard${tag} omega${tag}`,
    });
    items.push({
      id: `pair${tag}b`,
      channel: 'tasks',
      gates: [],
      title: `follow${tag} feat/worker-${tag} roll${tag} psi${tag}`,
    });
  }
  return items;
}

function buildSyntheticHarvest(total = 500) {
  const topics = ['quantization', 'speculative', 'prefill', 'attention', 'compiler', 'scheduler', 'memory', 'kernel'];
  const facets = ['benchmarks', 'production', 'dissent', 'papers', 'tooling'];
  const reports = facets.map((facet) => ({
    topic: 'Inference Runtime Benchmarks',
    domain: 'ai-ml',
    facet,
    window_days: 30,
    queries_run: [`${facet}-q1`, `${facet}-q2`],
    items: [],
    gaps: [`No ${facet} regression matrix linked.`],
  }));

  for (let i = 0; i < total; i++) {
    const rep = reports[i % reports.length];
    const isNearDup = i >= total - 60;
    const baseIdx = isNearDup ? (i - (total - 60)) : i;
    const topic = topics[baseIdx % topics.length];
    const tokenA = `toka${String(baseIdx).padStart(4, '0')}`;
    const tokenB = `tokb${String(baseIdx).padStart(4, '0')}`;
    const tokenC = `tokc${String(baseIdx).padStart(4, '0')}`;
    const handle = isNearDup ? `Reviewer${baseIdx}` : `Author${baseIdx}`;
    const statusId = String(900000000000000n + BigInt(i));
    rep.items.push({
      claim: `alpha${baseIdx} ${topic} beta${baseIdx} ${tokenA} gamma${baseIdx} ${tokenB} delta${baseIdx} ${tokenC} epsilon${baseIdx}.`,
      x_url: `https://x.com/${handle}/status/${statusId}`,
      author_handle: `@${handle}`,
      author_signal: isNearDup ? 'practitioner' : 'maintainer',
      date: '2026-12-24',
      primary_url: (baseIdx % 5 === 0 && !isNearDup) ? `https://example.org/bench/${tokenA}` : null,
      evidence_type: isNearDup ? 'benchmark' : 'production_report',
      quote: `zeta${baseIdx} ${tokenA} eta${baseIdx} ${tokenB} theta${baseIdx} ${tokenC}.`,
    });
  }
  return reports;
}

function buildSyntheticRecon(total = 500) {
  const half = Math.floor(total / 2);
  const webClaims = [];
  const xSignals = [];
  for (let i = 0; i < half; i++) {
    const tag = String(i).padStart(4, '0');
    const shared = i < 40;
    const topicKey = shared ? `shared-topic-${tag}` : `web-only-${tag}`;
    webClaims.push({
      id: `w${i}`,
      topic_key: topicKey,
      stance: 'supports',
      claim: `Web benchmark ${tag} confirms alpha${tag} latency beta${tag} throughput.`,
      source_url: `https://example.org/spec/${tag}`,
      source_tier: 'maintainer',
      evidence_type: 'benchmark',
      date: '2026-12-20',
      quote: `Benchmark ${tag} quote.`,
    });
    xSignals.push({
      topic_key: shared ? `shared-topic-${tag}` : `x-only-${tag}`,
      stance: shared && i < 20 ? 'contradicts' : 'supports',
      claim: `Practitioner ${tag} reports gamma${tag} behavior delta${tag} in production.`,
      x_url: `https://x.com/Builder${i}/status/${String(910000000000000n + BigInt(i))}`,
      author_handle: `@Builder${i}`,
      author_signal: 'practitioner',
      primary_url: null,
      date: '2026-12-22',
      quote: `Field report ${tag}.`,
    });
  }
  return {
    webReport: {
      premise: 'Synthetic recon benchmark premise',
      subagents_spawned: [{ angle: 'prior-art', query_focus: 'oss', status: 'completed' }],
      prior_art: [
        {
          name: 'ExistingTool',
          url: 'https://example.org/existing-tool',
          category: 'oss',
          maturity: 'production',
          license_or_pricing: 'MIT',
          why_it_beats_building: 'Production ready.',
          fatal_gaps: 'None major.',
        },
      ],
      claims: webClaims,
      strongest_case_against: 'ExistingTool already covers 90% of requirements in production.',
      coverage_gaps: [],
    },
    xReport: {
      topic: 'Synthetic recon topic',
      window_days: 90,
      queries_run: ['q1', 'q2'],
      signals: xSignals,
      traction_vs_vaporware: 'ExistingTool has steady practitioner adoption.',
      coverage_gaps: [],
    },
  };
}

function measure(fn, iterations = 5) {
  const warmup = fn();
  const times = [];
  let result = warmup;
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    result = fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  const p95 = times[Math.min(times.length - 1, Math.round(0.95 * (times.length - 1)))];
  return { median, p95, result };
}

function main() {
  const queue = buildSyntheticQueue(600);
  const harvest = buildSyntheticHarvest(500);
  const recon = buildSyntheticRecon(500);

  const verifyRun = measure(() => verifyRepo(ROOT), 5);
  assert.deepEqual(verifyRun.result.errors, [], `verifyRepo failed: ${verifyRun.result.errors.join('; ')}`);

  const dedupeRun = measure(() => findSuspectedDuplicates(queue), 5);
  assert.equal(dedupeRun.result.length, 25, `Expected 25 duplicate pairs, got ${dedupeRun.result.length}`);

  const harvestRun = measure(() => normalizeHarvest(harvest), 5);
  assert.equal(harvestRun.result.counts.items_kept, 500);
  assert.equal(harvestRun.result.counts.clusters, 440, `Expected 440 clusters, got ${harvestRun.result.counts.clusters}`);
  const corroborated = harvestRun.result.clusters.filter((c) => c.corroborated).length;
  assert.equal(corroborated, 60, `Expected 60 corroborated clusters, got ${corroborated}`);

  const reconRun = measure(() => auditRecon(recon), 5);
  assert.equal(reconRun.result.counts.evidence_kept, 500);
  assert.equal(reconRun.result.counts.contradicted, 20);
  assert.equal(reconRun.result.counts.corroborated, 20);

  const rows = [
    ['verify_catalog', verifyRun.median, verifyRun.p95, `${verifyRun.result.skillDirs.length} skills`],
    ['attention_dedupe_600', dedupeRun.median, dedupeRun.p95, `${(600 / (dedupeRun.median / 1000)).toFixed(0)} items/s`],
    ['xbrief_cluster_500', harvestRun.median, harvestRun.p95, `${(500 / (harvestRun.median / 1000)).toFixed(0)} posts/s`],
    ['recon_triangulate_500', reconRun.median, reconRun.p95, `${(500 / (reconRun.median / 1000)).toFixed(0)} claims/s`],
  ];

  console.log('=== agent-armory Offline Benchmark ===');
  console.log(`${'Stage'.padEnd(22)} ${'Median(ms)'.padStart(11)} ${'p95(ms)'.padStart(10)} ${'Throughput'.padStart(16)} ${'Ceiling(ms)'.padStart(12)}`);
  const failures = [];
  for (const [name, med, p95, tput] of rows) {
    const ceil = CEILINGS_MS[name];
    console.log(`${name.padEnd(22)} ${med.toFixed(2).padStart(11)} ${p95.toFixed(2).padStart(10)} ${tput.padStart(16)} ${ceil.toFixed(1).padStart(12)}`);
    if (med > ceil) failures.push(`${name}: ${med.toFixed(2)}ms > ${ceil.toFixed(1)}ms`);
  }
  console.log(
    `\nCorrectness fingerprint: ${JSON.stringify({
      skills: verifyRun.result.skillDirs.length,
      dedupe_pairs: dedupeRun.result.length,
      harvest_clusters: harvestRun.result.counts.clusters,
      corroborated,
      recon_contradicted: reconRun.result.counts.contradicted,
      recon_corroborated: reconRun.result.counts.corroborated,
    })}`,
  );
  if (failures.length > 0) {
    console.error(`REGRESSION FAILURES: ${failures.join('; ')}`);
    process.exit(1);
  }
}

main();
