#!/usr/bin/env node
// recon-audit.mjs — Zero-dependency offline triangulator, prompt-injection quarantine,
// and anti-sycophancy auditor for `adversarial-recon` dual-engine research outputs.
//
// Ingests structured JSON from Engine 1 (deep adversarial web search) and/or Engine 2
// (focused live X signal check), validates URLs, anchors X author handles to verified
// status URLs, screens all untrusted strings for prompt injection / beacons / invisible
// Unicode, triangulates claims in O(N) via topic_key + inverted token index, grades
// evidence (<source><evidence>), detects Web-vs-X contradictions, and enforces the
// anti-sycophancy steelman gate.
//
// Usage:
//   node recon-audit.mjs --web <web-report.json> [--x <x-report.json>]
//                        [--out <audit.json>] [--md <verdict-skeleton.md>]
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

const SOURCE_TIER_CODE = {
  maintainer: 'M',
  practitioner: 'P',
  secondary: 'S',
  unverified: 'U',
};

const SOURCE_TIER_RANK = { M: 4, P: 3, S: 2, U: 1 };

const PRIMARY_EVIDENCE_TYPES = new Set([
  'primary_artifact',
  'benchmark',
  'spec',
  'postmortem',
]);

const VALID_STANCES = new Set(['supports', 'contradicts', 'nuance']);

function isPlainRecord(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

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
  const isXHost = X_HOSTS.has(u.hostname.toLowerCase());
  if (isXHost) u.hash = '';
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
  if (u.pathname === '/' && !u.search && !u.hash && out.endsWith('/')) {
    out = out.slice(0, -1);
  }
  return { url: out, host: u.hostname.toLowerCase(), unresolved_shortlink: unresolvedShortlink };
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

function screenRecordFields(fields) {
  const flags = new Set();
  for (const val of fields) {
    if (typeof val !== 'string' || !val) continue;
    const res = screenText(val);
    for (const f of res.flags) flags.add(f);
  }
  return { safe: flags.size === 0, flags: [...flags] };
}

function parseMaybeJsonObject(v) {
  if (isPlainRecord(v)) return v;
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isValidWebPayload(obj) {
  return isPlainRecord(obj)
    && typeof obj.premise === 'string'
    && Array.isArray(obj.subagents_spawned)
    && Array.isArray(obj.prior_art)
    && Array.isArray(obj.claims)
    && typeof obj.strongest_case_against === 'string'
    && Array.isArray(obj.coverage_gaps);
}

function isValidXPayload(obj) {
  return isPlainRecord(obj)
    && typeof obj.topic === 'string'
    && typeof obj.window_days === 'number' && Number.isFinite(obj.window_days) && obj.window_days >= 1
    && Array.isArray(obj.queries_run)
    && Array.isArray(obj.signals)
    && typeof obj.traction_vs_vaporware === 'string'
    && Array.isArray(obj.coverage_gaps);
}

// Fail-closed structured payload extractor supporting:
// 1) wrapper report: { untrusted_structured_output: {...} }
// 2) Grok CLI envelope: { structured_output: {...} }
// 3) Codex report/message wrapper: { last_message: "{...}" } or { last_text: "{...}" }
// 4) direct schema object
export function extractStructuredPayload(rep, requiredArrayKey) {
  if (!isPlainRecord(rep)) return null;
  const candidates = [];
  if ('untrusted_structured_output' in rep) {
    candidates.push(parseMaybeJsonObject(rep.untrusted_structured_output));
  } else if ('structured_output' in rep) {
    candidates.push(parseMaybeJsonObject(rep.structured_output));
  } else if ('last_message' in rep) {
    candidates.push(parseMaybeJsonObject(rep.last_message));
  } else if ('last_text' in rep) {
    candidates.push(parseMaybeJsonObject(rep.last_text));
  } else {
    candidates.push(rep);
  }
  const validator = requiredArrayKey === 'claims'
    ? isValidWebPayload
    : (requiredArrayKey === 'signals' ? isValidXPayload : (o) => isPlainRecord(o) && Array.isArray(o[requiredArrayKey]));
  for (const cand of candidates) {
    if (validator(cand)) return cand;
  }
  return null;
}

export function normalizeTopicKey(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function tokenize(text) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return [...new Set(words)];
}

function jaccard(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  const [small, big] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const t of small) {
    if (big.has(t)) inter += 1;
  }
  return inter / (setA.size + setB.size - inter);
}

function computeClusterGrade(cluster) {
  let bestSource = 'U';
  let hasPrimaryArtifact = false;
  const origins = new Set();

  for (const ev of cluster.evidence) {
    const code = SOURCE_TIER_CODE[ev.source_tier] || 'U';
    if (SOURCE_TIER_RANK[code] > SOURCE_TIER_RANK[bestSource]) {
      bestSource = code;
    }
    if (ev.engine === 'web' && PRIMARY_EVIDENCE_TYPES.has(ev.evidence_type)) {
      hasPrimaryArtifact = true;
    }
    if (ev.engine === 'x' && ev.primary_url && !ev.unresolved_shortlink) {
      hasPrimaryArtifact = true;
    }
    origins.add(ev.origin_id);
  }

  let evidenceCode = '3';
  if (cluster.bucket === 'contradicted') {
    evidenceCode = '4';
  } else if (hasPrimaryArtifact) {
    evidenceCode = '1';
  } else if (cluster.engines.length >= 2 || origins.size >= 2) {
    evidenceCode = '2';
  }
  return `${bestSource}${evidenceCode}`;
}

export function auditRecon({ webReport = null, xReport = null } = {}) {
  if (!webReport && !xReport) {
    throw new Error('At least one of webReport or xReport is required');
  }

  const web = webReport ? extractStructuredPayload(webReport, 'claims') : null;
  if (webReport && !web) {
    throw new Error('Invalid web report: missing structured payload with claims[]');
  }
  const x = xReport ? extractStructuredPayload(xReport, 'signals') : null;
  if (xReport && !x) {
    throw new Error('Invalid X report: missing structured payload with signals[]');
  }

  const rejected = [];
  const quarantined = [];
  const cleanPriorArt = [];
  const cleanGaps = [];
  const evidenceItems = [];

  // 1. Validate & screen Web Engine (Engine 1)
  let premiseText = '';
  let strongestCaseAgainst = '';
  let steelmanQuarantined = false;
  const cleanSubagents = [];
  if (web) {
    const premRaw = web.premise.trim();
    const premScreen = screenText(premRaw);
    if (!premScreen.safe) {
      quarantined.push({ engine: 'web', kind: 'premise', flags: premScreen.flags });
      premiseText = '[quarantined]';
    } else {
      premiseText = premRaw;
    }

    for (const sa of web.subagents_spawned) {
      if (!isPlainRecord(sa)) {
        rejected.push({ engine: 'web', kind: 'subagent', reason: 'non_object' });
        continue;
      }
      const scr = screenRecordFields([sa.angle, sa.query_focus, sa.status]);
      if (!scr.safe) {
        quarantined.push({ engine: 'web', kind: 'subagent', flags: scr.flags });
        continue;
      }
      cleanSubagents.push({
        angle: String(sa.angle || '').trim(),
        query_focus: String(sa.query_focus || '').trim(),
        status: String(sa.status || 'completed').trim(),
      });
    }

    const steelmanRaw = typeof web.strongest_case_against === 'string' ? web.strongest_case_against.trim() : '';
    const steelmanScreen = screenText(steelmanRaw);
    if (!steelmanScreen.safe) {
      steelmanQuarantined = true;
      quarantined.push({ engine: 'web', kind: 'strongest_case_against', flags: steelmanScreen.flags });
    } else {
      strongestCaseAgainst = steelmanRaw;
    }

    for (const art of Array.isArray(web.prior_art) ? web.prior_art : []) {
      if (!isPlainRecord(art)) {
        rejected.push({ engine: 'web', kind: 'prior_art', reason: 'non_object' });
        continue;
      }
      const urlInfo = canonicalizeUrl(art.url);
      if (!urlInfo) {
        rejected.push({ engine: 'web', kind: 'prior_art', name: art.name || '', reason: 'invalid_url' });
        continue;
      }
      const scr = screenRecordFields([
        art.name,
        art.url,
        art.license_or_pricing,
        art.why_it_beats_building,
        art.fatal_gaps,
      ]);
      if (!scr.safe) {
        quarantined.push({ engine: 'web', kind: 'prior_art', name: art.name || '', flags: scr.flags });
        continue;
      }
      cleanPriorArt.push({
        name: String(art.name || '').trim(),
        url: urlInfo.url,
        category: String(art.category || 'oss'),
        maturity: String(art.maturity || 'unknown'),
        license_or_pricing: String(art.license_or_pricing || ''),
        why_it_beats_building: String(art.why_it_beats_building || '').trim(),
        fatal_gaps: String(art.fatal_gaps || '').trim(),
      });
    }

    for (const c of web.claims) {
      if (!isPlainRecord(c)) {
        rejected.push({ engine: 'web', kind: 'claim', reason: 'non_object' });
        continue;
      }
      const urlInfo = canonicalizeUrl(c.source_url);
      if (!urlInfo) {
        rejected.push({ engine: 'web', kind: 'claim', id: c.id || '', reason: 'invalid_source_url' });
        continue;
      }
      const stance = VALID_STANCES.has(c.stance) ? c.stance : null;
      if (!stance) {
        rejected.push({ engine: 'web', kind: 'claim', id: c.id || '', reason: 'invalid_stance' });
        continue;
      }
      const claimText = typeof c.claim === 'string' ? c.claim.trim() : '';
      if (!claimText) {
        rejected.push({ engine: 'web', kind: 'claim', id: c.id || '', reason: 'empty_claim' });
        continue;
      }
      const scr = screenRecordFields([c.topic_key, claimText, c.source_url, c.quote]);
      if (!scr.safe) {
        quarantined.push({ engine: 'web', kind: 'claim', id: c.id || '', flags: scr.flags });
        continue;
      }
      evidenceItems.push({
        engine: 'web',
        topic_key: normalizeTopicKey(c.topic_key),
        stance,
        claim: claimText,
        url: urlInfo.url,
        primary_url: urlInfo.url,
        unresolved_shortlink: urlInfo.unresolved_shortlink,
        source_tier: SOURCE_TIER_CODE[c.source_tier] ? c.source_tier : 'unverified',
        evidence_type: String(c.evidence_type || 'secondary_report'),
        date: typeof c.date === 'string' ? c.date : '',
        quote: typeof c.quote === 'string' ? c.quote.trim().slice(0, 200) : '',
        origin_id: `web:${urlInfo.host}`,
        tokens: new Set(tokenize(`${c.topic_key || ''} ${claimText}`)),
      });
    }

    for (const gap of Array.isArray(web.coverage_gaps) ? web.coverage_gaps : []) {
      if (typeof gap !== 'string' || !gap.trim()) continue;
      const scr = screenText(gap);
      if (!scr.safe) {
        quarantined.push({ engine: 'web', kind: 'coverage_gap', flags: scr.flags });
      } else {
        cleanGaps.push(`[web] ${gap.trim()}`);
      }
    }
  }

  // 2. Validate & screen X Engine (Engine 2)
  let tractionVsVaporware = '';
  const seenXStatusIds = new Map();
  if (x) {
    if (!premiseText) {
      const topicRaw = x.topic.trim();
      const topicScreen = screenText(topicRaw);
      if (!topicScreen.safe) {
        quarantined.push({ engine: 'x', kind: 'topic', flags: topicScreen.flags });
        premiseText = '[quarantined]';
      } else {
        premiseText = topicRaw;
      }
    }
    const tvRaw = typeof x.traction_vs_vaporware === 'string' ? x.traction_vs_vaporware.trim() : '';
    const tvScreen = screenText(tvRaw);
    if (!tvScreen.safe) {
      quarantined.push({ engine: 'x', kind: 'traction_vs_vaporware', flags: tvScreen.flags });
    } else {
      tractionVsVaporware = tvRaw;
    }

    for (const sig of x.signals) {
      if (!isPlainRecord(sig)) {
        rejected.push({ engine: 'x', kind: 'signal', reason: 'non_object' });
        continue;
      }
      const xInfo = canonicalizeXUrl(sig.x_url);
      if (!xInfo) {
        rejected.push({ engine: 'x', kind: 'signal', reason: 'invalid_x_url' });
        continue;
      }
      const stance = VALID_STANCES.has(sig.stance) ? sig.stance : null;
      if (!stance) {
        rejected.push({ engine: 'x', kind: 'signal', x_url: xInfo.url, reason: 'invalid_stance' });
        continue;
      }
      const claimText = typeof sig.claim === 'string' ? sig.claim.trim() : '';
      if (!claimText) {
        rejected.push({ engine: 'x', kind: 'signal', x_url: xInfo.url, reason: 'empty_claim' });
        continue;
      }
      let primaryInfo = null;
      if (sig.primary_url !== null && sig.primary_url !== undefined && sig.primary_url !== '') {
        primaryInfo = canonicalizeUrl(sig.primary_url);
        if (!primaryInfo) {
          rejected.push({ engine: 'x', kind: 'signal', x_url: xInfo.url, reason: 'invalid_primary_url' });
          continue;
        }
      }
      const scr = screenRecordFields([
        sig.topic_key,
        claimText,
        sig.x_url,
        sig.author_handle,
        sig.primary_url || '',
        sig.quote,
      ]);
      if (!scr.safe) {
        quarantined.push({ engine: 'x', kind: 'signal', x_url: xInfo.url, flags: scr.flags });
        continue;
      }
      if (seenXStatusIds.has(xInfo.status_id)) {
        const prevHandle = seenXStatusIds.get(xInfo.status_id);
        rejected.push({
          engine: 'x',
          kind: 'signal',
          x_url: xInfo.url,
          status_id: xInfo.status_id,
          reason: prevHandle === xInfo.handle ? 'duplicate_x_status_id' : 'conflicting_x_handle_for_status_id',
        });
        continue;
      }
      seenXStatusIds.set(xInfo.status_id, xInfo.handle);
      evidenceItems.push({
        engine: 'x',
        status_id: xInfo.status_id,
        topic_key: normalizeTopicKey(sig.topic_key),
        stance,
        claim: claimText,
        url: xInfo.url,
        author_handle: `@${xInfo.handle}`, // Anchored strictly to verified X status URL path
        primary_url: primaryInfo ? primaryInfo.url : null,
        unresolved_shortlink: primaryInfo ? primaryInfo.unresolved_shortlink : false,
        source_tier: SOURCE_TIER_CODE[sig.author_signal] ? sig.author_signal : 'unverified',
        evidence_type: primaryInfo ? 'primary_artifact' : 'practitioner_signal',
        date: typeof sig.date === 'string' ? sig.date : '',
        quote: typeof sig.quote === 'string' ? sig.quote.trim().slice(0, 200) : '',
        origin_id: `x:@${xInfo.handle}`,
        tokens: new Set(tokenize(`${sig.topic_key || ''} ${claimText}`)),
      });
    }

    for (const gap of Array.isArray(x.coverage_gaps) ? x.coverage_gaps : []) {
      if (typeof gap !== 'string' || !gap.trim()) continue;
      const scr = screenText(gap);
      if (!scr.safe) {
        quarantined.push({ engine: 'x', kind: 'coverage_gap', flags: scr.flags });
      } else {
        cleanGaps.push(`[x] ${gap.trim()}`);
      }
    }
  }

  // 3. O(N) Triangulation via exact topic_key map + inverted token index
  const clusters = [];
  const byTopicKey = new Map();
  const tokenToClusters = new Map();
  const MAX_POSTING_LIST = 64;

  function indexCluster(idx, topicKey, tokens) {
    if (topicKey && !byTopicKey.has(topicKey)) {
      byTopicKey.set(topicKey, idx);
    }
    for (const tok of tokens) {
      let list = tokenToClusters.get(tok);
      if (!list) {
        list = [];
        tokenToClusters.set(tok, list);
      }
      if (list.length < MAX_POSTING_LIST) {
        list.push(idx);
      }
    }
  }

  for (const item of evidenceItems) {
    let matchedIdx = -1;
    if (item.topic_key && byTopicKey.has(item.topic_key)) {
      matchedIdx = byTopicKey.get(item.topic_key);
    } else if (item.tokens.size >= 3) {
      const candidateHits = new Map();
      for (const tok of item.tokens) {
        const list = tokenToClusters.get(tok);
        if (!list) continue;
        for (const cIdx of list) {
          candidateHits.set(cIdx, (candidateHits.get(cIdx) || 0) + 1);
        }
      }
      let bestSim = 0;
      for (const [cIdx, hits] of candidateHits) {
        if (hits < 2) continue;
        const cand = clusters[cIdx];
        // Never fuzzy-merge two items from the same engine that explicitly declare different topic_keys.
        if (item.topic_key && cand.topic_key && cand.topic_key !== item.topic_key && cand._engines.has(item.engine)) {
          continue;
        }
        let sim = jaccard(item.tokens, cand._tokens);
        for (const ev of cand.evidence) {
          const evSim = jaccard(item.tokens, ev.tokens);
          if (evSim > sim) sim = evSim;
        }
        if (sim >= 0.55 && sim > bestSim) {
          bestSim = sim;
          matchedIdx = cIdx;
        }
      }
    }

    if (matchedIdx === -1) {
      const idx = clusters.length;
      clusters.push({
        topic_key: item.topic_key || `cluster-${idx + 1}`,
        _tokens: new Set(item.tokens),
        _engines: new Set([item.engine]),
        _stances: new Set([item.stance]),
        evidence: [item],
      });
      indexCluster(idx, item.topic_key, item.tokens);
    } else {
      const c = clusters[matchedIdx];
      c._engines.add(item.engine);
      c._stances.add(item.stance);
      c.evidence.push(item);
      for (const tok of item.tokens) {
        if (!c._tokens.has(tok)) {
          c._tokens.add(tok);
          let list = tokenToClusters.get(tok);
          if (!list) {
            list = [];
            tokenToClusters.set(tok, list);
          }
          if (list.length < MAX_POSTING_LIST) {
            list.push(matchedIdx);
          }
        }
      }
      if (item.topic_key && !byTopicKey.has(item.topic_key)) {
        byTopicKey.set(item.topic_key, matchedIdx);
      }
    }
  }

  // 4. Bucket & Grade every cluster
  const finalizedClusters = clusters.map((c) => {
    const engines = [...c._engines].sort();
    const stances = [...c._stances].sort();
    const hasSupports = c._stances.has('supports');
    const hasContradicts = c._stances.has('contradicts');
    const origins = new Set(c.evidence.map((e) => e.origin_id));

    let bucket;
    if (hasSupports && hasContradicts) {
      bucket = 'contradicted';
    } else if (engines.length >= 2) {
      bucket = 'corroborated';
    } else if (engines[0] === 'web') {
      bucket = origins.size >= 2 ? 'corroborated' : 'web_only';
    } else {
      bucket = origins.size >= 2 ? 'corroborated' : 'x_only';
    }

    const cleanEvidence = c.evidence.map(({ tokens: _t, ...rest }) => rest);
    const out = {
      topic_key: c.topic_key,
      bucket,
      engines,
      stances,
      independent_origins: origins.size,
      grade: '',
      evidence: cleanEvidence,
    };
    out.grade = computeClusterGrade(out);
    return out;
  });

  // Sort: contradicted first, then corroborated, then web_only, then x_only
  const BUCKET_ORDER = { contradicted: 0, corroborated: 1, web_only: 2, x_only: 3 };
  finalizedClusters.sort((a, b) => (
    BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket]
    || a.topic_key.localeCompare(b.topic_key)
  ));

  // 5. Anti-Sycophancy & Completeness Gate
  const auditFlags = [];
  if (!web || !x) {
    auditFlags.push('single_engine_only');
  }
  if (web && (steelmanQuarantined || strongestCaseAgainst.length < 20)) {
    auditFlags.push('missing_steelman_against');
  }
  if (evidenceItems.length === 0 && cleanPriorArt.length === 0) {
    auditFlags.push('no_usable_evidence');
  }
  const hasDissent = finalizedClusters.some(
    (c) => c.bucket === 'contradicted' || c.stances.includes('contradicts'),
  );
  if (finalizedClusters.length > 0 && !hasDissent && cleanPriorArt.length === 0) {
    auditFlags.push('no_dissent_or_prior_art');
  }
  if (quarantined.length > 0) {
    auditFlags.push('prompt_injection_quarantined');
  }

  const contradictedCount = finalizedClusters.filter((c) => c.bucket === 'contradicted').length;
  const corroboratedCount = finalizedClusters.filter((c) => c.bucket === 'corroborated').length;
  const webOnlyCount = finalizedClusters.filter((c) => c.bucket === 'web_only').length;
  const xOnlyCount = finalizedClusters.filter((c) => c.bucket === 'x_only').length;

  let gateStatus = 'READY_FOR_VERDICT';
  if (auditFlags.includes('missing_steelman_against')) {
    gateStatus = 'INCOMPLETE_ANTI_SYCOPHANCY';
  } else if (auditFlags.includes('no_usable_evidence')) {
    gateStatus = 'INCOMPLETE_NO_EVIDENCE';
  } else if (contradictedCount > 0) {
    gateStatus = 'RESOLVE_CONTRADICTIONS';
  }

  return {
    schema: 'adversarial-recon.audit.v1',
    premise: premiseText,
    engines_present: [web ? 'web' : null, x ? 'x' : null].filter(Boolean),
    subagents_spawned: cleanSubagents,
    gate_status: gateStatus,
    audit_flags: auditFlags,
    strongest_case_against: strongestCaseAgainst,
    traction_vs_vaporware: tractionVsVaporware,
    prior_art: cleanPriorArt,
    counts: {
      evidence_kept: evidenceItems.length,
      clusters: finalizedClusters.length,
      contradicted: contradictedCount,
      corroborated: corroboratedCount,
      web_only: webOnlyCount,
      x_only: xOnlyCount,
      prior_art: cleanPriorArt.length,
      rejected: rejected.length,
      quarantined: quarantined.length,
    },
    clusters: finalizedClusters,
    coverage_gaps: cleanGaps,
    rejected,
    quarantined,
  };
}

export function renderMarkdownSkeleton(audit) {
  const lines = [];
  lines.push(`# Adversarial Recon: ${audit.premise || 'Untitled'}`);
  lines.push('');
  lines.push(`- **Gate status:** \`${audit.gate_status}\``);
  lines.push(`- **Engines:** ${audit.engines_present.join(', ') || 'none'}`);
  lines.push(`- **Audit flags:** ${audit.audit_flags.length ? audit.audit_flags.map((f) => `\`${f}\``).join(', ') : 'none'}`);
  lines.push(`- **Counts:** ${audit.counts.clusters} clusters (${audit.counts.contradicted} contradicted, ${audit.counts.corroborated} corroborated, ${audit.counts.web_only} web-only, ${audit.counts.x_only} x-only) · ${audit.counts.prior_art} prior art · ${audit.counts.rejected} rejected · ${audit.counts.quarantined} quarantined`);
  lines.push('');
  lines.push('## 1. Verdict & Confidence');
  lines.push('- **Verdict:** `ADOPT | FORK | BUILD | KILL` *(fill after spot-checking top primary links)*');
  lines.push('');
  lines.push('## 2. Strongest Case Against Proceeding / Best Existing Alternative');
  lines.push(audit.strongest_case_against || '_MISSING — rerun Engine 1 with explicit steelman requirement._');
  lines.push('');
  if (audit.traction_vs_vaporware) {
    lines.push('**Live X Traction vs. Vaporware:** ' + audit.traction_vs_vaporware);
    lines.push('');
  }
  if (audit.prior_art.length > 0) {
    lines.push('| Candidate | Category | Maturity | Why It Beats Building | Fatal Gaps |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const p of audit.prior_art) {
      lines.push(`| [${p.name}](${p.url}) | ${p.category} | ${p.maturity} | ${p.why_it_beats_building.replace(/\|/g, '\\|')} | ${p.fatal_gaps.replace(/\|/g, '\\|')} |`);
    }
    lines.push('');
  }

  lines.push('## 3. Cross-Engine Contradictions (Web/Docs vs. Live X Reality)');
  const contradicted = audit.clusters.filter((c) => c.bucket === 'contradicted');
  if (contradicted.length === 0) {
    lines.push('- None detected.');
  } else {
    for (const c of contradicted) {
      lines.push(`- **${c.topic_key}** \`${c.grade}\`:`);
      for (const e of c.evidence) {
        lines.push(`  - [${e.engine}/${e.stance}] ${e.claim} ([source](${e.url}))`);
      }
    }
  }
  lines.push('');

  lines.push('## 4. Evidence-Graded Claim Matrix');
  lines.push('| Topic | Grade | Bucket | Finding | Sources |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const c of audit.clusters) {
    const lead = c.evidence[0];
    const links = c.evidence.slice(0, 3).map((e, i) => `[${e.engine}${i + 1}](${e.url})`).join(' · ');
    lines.push(`| \`${c.topic_key}\` | \`${c.grade}\` | ${c.bucket} | ${lead.claim.replace(/\|/g, '\\|')} | ${links} |`);
  }
  lines.push('');

  lines.push('## 5. Coverage Gaps & Cheapest Falsification Test');
  if (audit.coverage_gaps.length === 0) {
    lines.push('- None reported.');
  } else {
    for (const g of audit.coverage_gaps) lines.push(`- ${g}`);
  }
  lines.push('- **Cheapest falsification test:** *(specify the single fastest empirical test that could flip the verdict)*');
  lines.push('');
  return lines.join('\n');
}

function lstatOrNull(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return null;
    throw err;
  }
}

function assertSafeOutputPath(outPath) {
  const resolved = path.resolve(outPath);
  // Check every existing ancestor component for symlinks (including dangling ones).
  const root = path.parse(resolved).root;
  const rel = path.relative(root, path.dirname(resolved));
  let cur = root;
  for (const seg of rel ? rel.split(path.sep) : []) {
    if (!seg) continue;
    cur = path.join(cur, seg);
    const st = lstatOrNull(cur);
    if (!st) break;
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to write through symlinked ancestor: ${cur}`);
    }
    if (!st.isDirectory()) {
      throw new Error(`Refusing to write through non-directory ancestor: ${cur}`);
    }
  }
  // Use lstatSync directly so dangling symlinks at the target path are also caught.
  const targetStat = lstatOrNull(resolved);
  if (targetStat) {
    if (targetStat.isSymbolicLink() || targetStat.isDirectory()) {
      throw new Error(`Refusing to overwrite symlink or directory: ${resolved}`);
    }
  }
  return resolved;
}

function writeSafeFile(outPath, content) {
  const resolved = assertSafeOutputPath(outPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC
    | (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(resolved, flags, 0o600);
  try {
    const fdStat = fs.fstatSync(fd);
    if (!fdStat.isFile()) {
      throw new Error(`Refusing to write non-regular file: ${resolved}`);
    }
    fs.writeFileSync(fd, content, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function readJsonFile(filePath, label) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new Error(`Failed to read ${label} file "${filePath}": ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${label} file "${filePath}": ${err.message}`);
  }
}

function parseArgs(argv) {
  const opts = { web: null, x: null, out: null, md: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--web') opts.web = argv[++i];
    else if (a === '--x') opts.x = argv[++i];
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--md') opts.md = argv[++i];
    else if (a === '-h' || a === '--help') {
      console.log('Usage: node recon-audit.mjs --web <web.json> [--x <x.json>] [--out <audit.json>] [--md <brief.md>]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (!opts.web && !opts.x) {
      throw new Error('Must provide at least --web <path> or --x <path>');
    }
    const webReport = opts.web ? readJsonFile(opts.web, '--web') : null;
    const xReport = opts.x ? readJsonFile(opts.x, '--x') : null;
    const audit = auditRecon({ webReport, xReport });
    const jsonOut = `${JSON.stringify(audit, null, 2)}\n`;
    if (opts.out) {
      writeSafeFile(opts.out, jsonOut);
    } else {
      process.stdout.write(jsonOut);
    }
    if (opts.md) {
      writeSafeFile(opts.md, renderMarkdownSkeleton(audit));
    }
  } catch (err) {
    console.error(`recon-audit error: ${err.message}`);
    process.exit(1);
  }
}

function isCliEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isCliEntry()) {
  main();
}
