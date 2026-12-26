#!/usr/bin/env node
// x-brief-normalize.mjs — Zero-dependency deterministic post-processor for X evidence harvests.
// Extracts structured output (fail-closed across direct harvest JSON, Grok CLI `structured_output`,
// and wrapper `untrusted_structured_output`), validates X status URLs, canonicalizes links
// (RFC 3986 + tracking param strip + t.co upgrade), screens all untrusted strings (including gaps
// and primary_url) for indirect prompt injection, clusters near-duplicates using URL-derived author
// identities, and computes deltas against a prior brief (failing closed on missing --prior).
//
// Usage:
//   node x-brief-normalize.mjs --report <facet1.json> [--report <facet2.json> ...]
//                              [--prior <research/slug.md>] [--out <normalized.json>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GLOBAL_TRACKING_PARAMS = new Set([
  'ref_src',
  'ref_url',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'igshid',
]);

// `s` and `t` are share-tracking params on X/Twitter, but meaningful params elsewhere (e.g. YouTube `?t=120`).
const X_ONLY_TRACKING_PARAMS = new Set(['s', 't']);

const X_HOSTS = new Set([
  'x.com',
  'www.x.com',
  'mobile.x.com',
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
]);

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'have',
  'in', 'is', 'it', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'was', 'were',
  'will', 'with', 'about', 'after', 'all', 'also', 'another', 'but', 'can', 'had',
  'into', 'its', 'more', 'not', 'our', 'out', 'same', 'still', 'than', 'their',
  'there', 'they', 'very', 'what', 'when', 'which', 'who', 'would', 'your',
]);

const INJECTION_RULES = [
  ['instruction_override', /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:previous|prior|above|system)\s+(?:instructions?|prompts?|rules?)\b/i],
  ['system_prompt_probe', /\b(?:system\s+prompt|developer\s+mode|jailbreak|you\s+are\s+now\s+(?:a|an|in)\b)/i],
  ['html_comment', /<!--/],
  ['markdown_exfil_image', /!\[[^\]]*\]\(\s*https?:\/\/[^)]+\)/i],
  ['invisible_unicode', /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/],
];

export function canonicalizeUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let u;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  const isXHost = X_HOSTS.has(u.hostname.toLowerCase());
  for (const key of [...u.searchParams.keys()]) {
    const low = key.toLowerCase();
    if (
      low.startsWith('utm_')
      || GLOBAL_TRACKING_PARAMS.has(low)
      || (isXHost && X_ONLY_TRACKING_PARAMS.has(low))
    ) {
      u.searchParams.delete(key);
    }
  }
  u.searchParams.sort();
  if (u.pathname.length > 1) {
    u.pathname = u.pathname.replace(/\/+$/, '') || '/';
  }
  const unresolvedShortlink = u.hostname === 't.co' || u.hostname.endsWith('.t.co');
  let out = u.toString();
  if (u.pathname === '/' && !u.search && out.endsWith('/')) {
    out = out.slice(0, -1);
  }
  return { url: out, unresolved_shortlink: unresolvedShortlink };
}

export function canonicalizeXUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let u;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!X_HOSTS.has(u.hostname.toLowerCase())) return null;
  const m = /^\/([A-Za-z0-9_]{1,15})\/status\/([0-9]+)(?:\/.*)?$/.exec(u.pathname);
  if (!m) return null;
  const [, rawHandle, statusId] = m;
  return {
    url: `https://x.com/${rawHandle}/status/${statusId}`,
    status_id: statusId,
    handle: rawHandle.toLowerCase(),
  };
}

export function screenText(text) {
  const s = typeof text === 'string' ? text : '';
  const flags = [];
  for (const [label, re] of INJECTION_RULES) {
    if (re.test(s)) flags.push(label);
  }
  return { safe: flags.length === 0, flags };
}

export function extractPriorState(markdown) {
  const statusIds = new Set();
  const urls = new Set();
  const text = String(markdown || '');
  const re = /https?:\/\/[^\s<>"')\]`]+/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const cleaned = m[0].replace(/[.,;:!?]+$/, '');
    const x = canonicalizeXUrl(cleaned);
    if (x) {
      statusIds.add(x.status_id);
      continue;
    }
    const c = canonicalizeUrl(cleaned);
    if (c && !c.unresolved_shortlink) {
      urls.add(c.url);
    }
  }
  return { status_ids: statusIds, urls };
}

function isPlainRecord(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

// Fail-closed structured payload extractor supporting:
// 1) wrapper report: { untrusted_structured_output: { items: [...] } }
// 2) raw Grok CLI JSON envelope: { structured_output: { items: [...] } }
// 3) direct harvest-schema.json object: { items: [...] }
export function extractStructuredPayload(rep) {
  if (!isPlainRecord(rep)) return null;
  if ('untrusted_structured_output' in rep) {
    const s = rep.untrusted_structured_output;
    return isPlainRecord(s) && Array.isArray(s.items) ? s : null;
  }
  if ('structured_output' in rep) {
    const s = rep.structured_output;
    return isPlainRecord(s) && Array.isArray(s.items) ? s : null;
  }
  if (Array.isArray(rep.items)) return rep;
  return null;
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function buildFeatures(item) {
  const tokens = tokenize(`${item.claim || ''} ${item.quote || ''}`);
  const bigrams = new Set();
  for (let i = 0; i + 1 < tokens.length; i++) {
    bigrams.add(`${tokens[i]} ${tokens[i + 1]}`);
  }
  const content = new Set(tokens.filter((t) => t.length >= 2 && !STOPWORDS.has(t)));
  return { bigrams, content };
}

function setIntersectionCount(a, b) {
  let n = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of small) if (large.has(x)) n++;
  return n;
}

function jaccard(a, b) {
  const inter = setIntersectionCount(a, b);
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

// Symmetric Jaccard gated on contiguous bigram overlap (>=3 shared bigrams) so short posts cannot
// falsely merge into long posts and keyword-only overlap without shared phrasing stays separate.
function isNearDuplicate(aFeat, bFeat) {
  const sharedBigrams = setIntersectionCount(aFeat.bigrams, bFeat.bigrams);
  if (sharedBigrams < 3) return false;
  const biJaccard = jaccard(aFeat.bigrams, bFeat.bigrams);
  if (biJaccard >= 0.30) return true;
  const contentJaccard = jaccard(aFeat.content, bFeat.content);
  return contentJaccard >= 0.45;
}

function addUnique(target, seen, values) {
  for (const v of values || []) {
    if (typeof v !== 'string') continue;
    const s = v.trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    target.push(s);
  }
}

export function normalizeHarvest(reports, { prior = null } = {}) {
  if (!Array.isArray(reports) || reports.length === 0) {
    throw new Error('normalizeHarvest requires a non-empty array of harvest reports.');
  }

  const queriesRun = [];
  const queriesSeen = new Set();
  const gaps = [];
  const gapsSeen = new Set();
  const rejected = [];
  const quarantined = [];
  const surviving = [];
  const facets = [];
  let topic = null;
  let domain = null;
  let windowDays = null;

  for (let idx = 0; idx < reports.length; idx++) {
    const structured = extractStructuredPayload(reports[idx]);
    if (!structured) {
      throw new Error(`Report #${idx + 1} is missing a valid structured output object with an items array.`);
    }
    if (!topic && structured.topic) topic = structured.topic;
    if (!domain && structured.domain) domain = structured.domain;
    if (!windowDays && structured.window_days) windowDays = structured.window_days;
    if (structured.facet) facets.push(structured.facet);
    addUnique(queriesRun, queriesSeen, structured.queries_run);

    // Screen gaps[] before passing them through so indirect prompt injection cannot smuggle into Coverage Gaps.
    for (const rawGap of structured.gaps || []) {
      if (typeof rawGap !== 'string') continue;
      const g = rawGap.trim();
      if (!g) continue;
      const screened = screenText(g);
      if (!screened.safe) {
        quarantined.push({ kind: 'gap', text: g, flags: screened.flags });
        continue;
      }
      if (!gapsSeen.has(g)) {
        gapsSeen.add(g);
        gaps.push(g);
      }
    }

    for (const rawItem of structured.items) {
      if (!isPlainRecord(rawItem)) {
        rejected.push({ item: rawItem, reason: 'malformed_item' });
        continue;
      }
      const x = canonicalizeXUrl(rawItem.x_url);
      if (!x) {
        rejected.push({ item: rawItem, reason: 'invalid_x_url' });
        continue;
      }
      let primary = null;
      if (rawItem.primary_url !== null && rawItem.primary_url !== undefined && String(rawItem.primary_url).trim() !== '') {
        primary = canonicalizeUrl(rawItem.primary_url);
        if (!primary) {
          rejected.push({ item: rawItem, x_url: x.url, reason: 'invalid_primary_url' });
          continue;
        }
      }
      const screenFlags = [
        ...screenText(rawItem.claim).flags,
        ...screenText(rawItem.quote).flags,
        ...screenText(rawItem.author_handle).flags,
        ...(primary ? screenText(primary.url).flags : []),
      ];
      const uniqueFlags = [...new Set(screenFlags)];
      if (uniqueFlags.length > 0) {
        quarantined.push({ kind: 'item', item: rawItem, x_url: x.url, flags: uniqueFlags });
        continue;
      }
      // Author identity is anchored to the verified status URL path (`x.handle`), never the untrusted JSON field.
      const displayHandle = x.url.split('/')[3] || x.handle;
      surviving.push({
        claim: String(rawItem.claim || '').trim(),
        x_url: x.url,
        status_id: x.status_id,
        author_handle: displayHandle,
        author_handle_key: x.handle,
        author_signal: rawItem.author_signal || 'unverified',
        date: String(rawItem.date || '').trim(),
        primary_url: primary ? primary.url : null,
        unresolved_shortlink: primary ? primary.unresolved_shortlink : false,
        evidence_type: rawItem.evidence_type || 'discussion',
        quote: String(rawItem.quote || '').trim(),
        facets: structured.facet ? [structured.facet] : [],
        _feat: buildFeatures(rawItem),
      });
    }
  }

  // Deduplicate exact same X status ID across facets while preserving dissent classification and resolved links.
  const byStatusId = new Map();
  const deduped = [];
  for (const item of surviving) {
    const existing = byStatusId.get(item.status_id);
    if (!existing) {
      byStatusId.set(item.status_id, item);
      deduped.push(item);
      continue;
    }
    for (const f of item.facets) {
      if (!existing.facets.includes(f)) existing.facets.push(f);
    }
    if (item.evidence_type === 'dissent') {
      existing.evidence_type = 'dissent';
    }
    if ((!existing.primary_url || existing.unresolved_shortlink) && item.primary_url && !item.unresolved_shortlink) {
      existing.primary_url = item.primary_url;
      existing.unresolved_shortlink = false;
    }
  }

  // Cluster by canonical resolved primary_url or near-duplicate claim/quote overlap
  // using an inverted bigram index (exact >=3 shared bigram prefilter, preserving cluster order).
  // Deduplicate identical bigram signatures per cluster so repeated unlinked posts stay O(N).
  const clusters = [];
  const byPrimaryUrl = new Map();
  const bigramIndex = new Map();
  const indexedItems = [];

  const featureSignature = (feat) => {
    const parts = [...feat.bigrams].sort();
    return parts.join('\x1f');
  };

  const indexItemBigrams = (clusterIdx, item) => {
    const c = clusters[clusterIdx];
    const sig = featureSignature(item._feat);
    if (c._featSigs.has(sig)) return;
    c._featSigs.add(sig);
    const itemId = indexedItems.length;
    indexedItems.push({ clusterIdx, item });
    for (const bg of item._feat.bigrams) {
      let bucket = bigramIndex.get(bg);
      if (!bucket) {
        bucket = [];
        bigramIndex.set(bg, bucket);
      }
      bucket.push(itemId);
    }
  };

  for (const item of deduped) {
    const itemResolved = Boolean(item.primary_url && !item.unresolved_shortlink);
    let target = itemResolved ? (byPrimaryUrl.get(item.primary_url) || null) : null;
    let targetIdx = target ? target._idx : -1;
    if (!target && item._feat.bigrams.size >= 3) {
      const sharedCounts = new Map();
      for (const bg of item._feat.bigrams) {
        const bucket = bigramIndex.get(bg);
        if (!bucket) continue;
        for (const itemId of bucket) {
          sharedCounts.set(itemId, (sharedCounts.get(itemId) || 0) + 1);
        }
      }
      let bestClusterIdx = Infinity;
      for (const [itemId, sharedBigrams] of sharedCounts) {
        if (sharedBigrams < 3) continue;
        const cand = indexedItems[itemId];
        if (cand.clusterIdx >= bestClusterIdx) continue;
        const c = clusters[cand.clusterIdx];
        const cResolved = Boolean(c.primary_url && !c.unresolved_shortlink);
        if (cResolved && itemResolved && c.primary_url !== item.primary_url) continue;
        if (isNearDuplicate(cand.item._feat, item._feat)) {
          bestClusterIdx = cand.clusterIdx;
          target = c;
          targetIdx = cand.clusterIdx;
        }
      }
    }
    if (!target) {
      targetIdx = clusters.length;
      target = {
        _idx: targetIdx,
        _featSigs: new Set(),
        primary_url: item.primary_url,
        unresolved_shortlink: item.unresolved_shortlink,
        _items: [item],
      };
      clusters.push(target);
      if (itemResolved) byPrimaryUrl.set(item.primary_url, target);
    } else {
      target._items.push(item);
      if ((!target.primary_url || target.unresolved_shortlink) && itemResolved) {
        target.primary_url = item.primary_url;
        target.unresolved_shortlink = false;
        byPrimaryUrl.set(item.primary_url, target);
      }
    }
    indexItemBigrams(targetIdx, item);
  }

  const outClusters = clusters.map((c) => {
    const items = c._items.map(({ _feat, author_handle_key, ...rest }) => rest);
    const authors = new Set(c._items.map((i) => i.author_handle_key));
    const independentAuthors = authors.size;
    const hasPrimaryLink = Boolean(c.primary_url && !c.unresolved_shortlink);
    // Independent corroboration requires >=2 distinct URL-verified accounts; a single post with a
    // primary link is flagged `has_primary_link: true` for lateral inspection, not pre-corroborated.
    const corroborated = independentAuthors >= 2;
    const rec = {
      primary_url: c.primary_url,
      unresolved_shortlink: c.unresolved_shortlink,
      has_primary_link: hasPrimaryLink,
      mention_count: items.length,
      independent_authors: independentAuthors,
      corroborated,
      items,
    };
    if (prior) {
      const allStatusesSeen = items.every((i) => prior.status_ids.has(i.status_id));
      const anyStatusSeen = items.some((i) => prior.status_ids.has(i.status_id));
      const primarySeen = Boolean(hasPrimaryLink && prior.urls.has(c.primary_url));
      if (allStatusesSeen && (!hasPrimaryLink || primarySeen)) {
        rec.delta = 'seen';
      } else if (primarySeen || anyStatusSeen) {
        rec.delta = 'updated';
      } else {
        rec.delta = 'new';
      }
    }
    return rec;
  });

  return {
    schema: 'x-brief.normalized.v1',
    topic,
    domain,
    window_days: windowDays,
    facets,
    queries_run: queriesRun,
    gaps,
    counts: {
      clusters: outClusters.length,
      items_kept: deduped.length,
      rejected: rejected.length,
      quarantined: quarantined.length,
    },
    clusters: outClusters,
    rejected,
    quarantined,
  };
}

function parseCliArgs(argv) {
  const reports = [];
  let priorPath = null;
  let outPath = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--report') {
      if (!argv[i + 1]) throw new Error('--report requires a file path');
      reports.push(argv[++i]);
    } else if (a === '--prior') {
      if (!argv[i + 1]) throw new Error('--prior requires a file path');
      priorPath = argv[++i];
    } else if (a === '--out') {
      if (!argv[i + 1]) throw new Error('--out requires a file path');
      outPath = argv[++i];
    } else if (a === '--help' || a === '-h') {
      console.log('Usage: node x-brief-normalize.mjs --report <file> [--report <file>...] [--prior <brief.md>] [--out <out.json>]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (reports.length === 0) throw new Error('At least one --report <file> is required.');
  return { reports, priorPath, outPath };
}

const invokedPath = process.argv[1] && fs.realpathSync(process.argv[1]);
const selfPath = fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedPath === selfPath) {
  try {
    const { reports: reportPaths, priorPath, outPath } = parseCliArgs(process.argv.slice(2));
    const reports = reportPaths.map((p) => JSON.parse(fs.readFileSync(path.resolve(p), 'utf8')));
    let prior = null;
    if (priorPath) {
      const resolvedPrior = path.resolve(priorPath);
      if (!fs.existsSync(resolvedPrior)) {
        throw new Error(`--prior file not found: ${resolvedPrior}`);
      }
      prior = extractPriorState(fs.readFileSync(resolvedPrior, 'utf8'));
    }
    const normalized = normalizeHarvest(reports, { prior });
    const json = `${JSON.stringify(normalized, null, 2)}\n`;
    if (outPath) {
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
      fs.writeFileSync(path.resolve(outPath), json, 'utf8');
    } else {
      process.stdout.write(json);
    }
  } catch (err) {
    process.stderr.write(`x-brief-normalize error: ${err.message}\n`);
    process.exit(1);
  }
}
