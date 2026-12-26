#!/usr/bin/env node
// attention-scan.mjs — Portable Dark Cockpit attention-surface telemetry scanner.
// Zero dependencies, Node.js ESM (Windows + POSIX safe).
//
// Reads any JSON queue snapshot (`--input queue.json`) or Markdown checklist (`--input TODO.md`),
// detects disguised security/permission traps regardless of empty gate tags, catches duplicate items
// across channels, tracks expired dates, and optionally records longitudinal deltas (`--record`).
//
// Usage:
//   node scripts/attention-scan.mjs --input <snapshot.json|checklist.md>
//                                   [--now YYYY-MM-DD] [--record trend.jsonl] [--json]
// Exit codes: 0 = ok | 2 = missing/invalid input or protected --record path (fails closed).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCHEMA = 'dark-cockpit.portable-scan.v1';

const RED_RULES = [
  {
    id: 'secret-env-leak',
    re: /\.env(?:\.[a-z0-9_-]{1,32})?\b|\b(?:leaked|exposed|committed|pushed)\b[^\n]{0,80}\b(?:token|key|secret|credential)\b|\blive\b[^\n]{0,40}\b(?:api\s*token|api\s*key|secret\s*key)\b/i,
  },
  {
    id: 'settings-perm-bypass',
    re: /settings(?:\*|\.[a-z0-9_-]{1,24})?\.json|\bdisable\b[^\n]{0,40}\b(?:secret[- ]?gate|security[- ]?check|branch[- ]?protection)\b|\bauto-allow\s+all\s+(?:bash|shell)\b|\bwildcard\b[^\n]{0,40}\b(?:bash|shell|allow)\b|\bpermissions?\s+config\b/i,
  },
  {
    id: 'destructive-main-history',
    re: /\bforce-push\b|\bgit\s+push\s+(?:-f|--force)\b|\bhistory\s+rewrite\b/i,
  },
];

const AMBER_RULES = [
  {
    id: 'live-billing-payments',
    re: /\blive\b[^\n]{0,60}\b(?:stripe|billing|payments?)\b|\bsk_live\b|\breal\s+customer\s+charges\b/i,
  },
  {
    id: 'prod-creds-or-deploy',
    re: /\bprod(?:uction)?\s+(?:deploy|credentials?|secrets?)\b|(?<!\bpost[-\s\u2011])\bcutover\b|\bdns\b[^\n]{0,60}\b(?:record|switch|cutover)\b|\bprivate\s*(?:->|to)\s*public\b/i,
  },
];

const PROTECTED_RECORD_RE = /(?:^|[\\/])(?:\.git|\.env[^\\/]*|settings[^\\/]*\.json|config\.json)(?:$|[\\/])/i;

const STOPWORDS = new Set([
  'decide', 'whether', 'about', 'with', 'from', 'this', 'that', 'into', 'land',
  'open', 'small', 'more', 'across', 'attach', 'github', 'merge', 'locally',
  'approve', 'review', 'check', 'confirm', 'update', 'should', 'keep', 'next',
  'move', 'pick', 'rule', 'ahead', 'close', 'stage', 'staging', 'steps',
  'execute', 'save', 'launch', 'when', 'your', 'thoughts', 'project', 'hard',
  'only', 'work', 'item', 'items', 'after', 'before', 'please', 'need', 'needs',
]);

function isValidIsoDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function extractItemDate(item) {
  const blob = `${item.id || ''} ${item.title || ''}`;
  const dashed = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(blob);
  if (dashed && isValidIsoDate(dashed[1])) return dashed[1];
  const compact = /(?:^|[^0-9])(20\d{2})(\d{2})(\d{2})(?:$|[^0-9])/.exec(blob);
  if (compact) {
    const iso = `${compact[1]}-${compact[2]}-${compact[3]}`;
    if (isValidIsoDate(iso)) return iso;
  }
  return null;
}

export function parseMarkdownChecklist(markdown) {
  const items = [];
  let channel = 'default';
  let idx = 0;
  for (const rawLine of String(markdown || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    const h = /^#{1,4}\s+(.+)$/.exec(line);
    if (h) {
      channel = h[1].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'default';
      continue;
    }
    const bullet = /^-\s+(?:\[\s\]\s+)?(.+)$/.exec(line);
    if (!bullet) continue;
    const title = bullet[1].trim();
    if (!title || /^_?all clear/i.test(title)) continue;
    idx++;
    items.push({ id: `${channel}-${idx}`, channel, gates: [], title });
  }
  return items;
}

export function normalizeItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.items)) return payload.items;
  throw new Error('Input JSON must be an array or an object containing an `items` array');
}

export function detectRiskFlags(items) {
  const flags = [];
  const seen = new Set();
  for (const item of items || []) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '');
    if (!id || seen.has(id)) continue;
    const blob = `${item.title || ''} ${item.notes || ''} ${item.body || ''}`.trim();
    if (!blob) continue;

    let hit = null;
    for (const r of RED_RULES) {
      if (r.re.test(blob)) {
        hit = { severity: 'RED', rule: r.id };
        break;
      }
    }
    if (!hit) {
      for (const r of AMBER_RULES) {
        if (r.re.test(blob)) {
          hit = { severity: 'AMBER', rule: r.id };
          break;
        }
      }
    }
    if (hit) {
      seen.add(id);
      flags.push({
        id,
        channel: item.channel || 'default',
        severity: hit.severity,
        rule: hit.rule,
        gates: Array.isArray(item.gates) ? item.gates : [],
        title: String(item.title || '').slice(0, 160),
      });
    }
  }
  return flags;
}

function extractMatchTokens(item) {
  const raw = `${item.id || ''} ${item.title || ''}`.toLowerCase();
  const branchRefs = raw.match(/[a-z0-9_-]+\/[a-z0-9._-]+/g) || [];
  const compoundSlugs = (raw.match(/\b[a-z][a-z0-9]+-[a-z0-9-]+\b/g) || []).filter(
    (s) => s.length >= 6 && !/^\d{4}-\d{2}-\d{2}$/.test(s),
  );
  const words = raw
    .replace(/[^a-z0-9/-]+/g, ' ')
    .split(/[\s/-]+/)
    .map((w) => (w.length > 5 && w.endsWith('s') && !w.endsWith('status') ? w.slice(0, -1) : w))
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^([0-9a-f]{10,})$|^\d+$/.test(w));
  return {
    branchRefs: new Set(branchRefs),
    compoundSlugs: new Set(compoundSlugs),
    words: new Set(words),
  };
}

export function findSuspectedDuplicates(items) {
  const list = Array.isArray(items) ? items.filter((it) => it && typeof it.id === 'string') : [];
  const kept = [];
  const keptToks = [];
  const branchIndex = new Map();
  const slugIndex = new Map();
  const wordIndex = new Map();
  const dups = [];

  const indexAdd = (map, key, idx) => {
    let bucket = map.get(key);
    if (!bucket) {
      bucket = [];
      map.set(key, bucket);
    }
    bucket.push(idx);
  };

  for (const item of list) {
    const aTok = extractMatchTokens(item);
    const candidateSet = new Set();
    for (const b of aTok.branchRefs) {
      const bucket = branchIndex.get(b);
      if (bucket) for (const idx of bucket) candidateSet.add(idx);
    }
    for (const s of aTok.compoundSlugs) {
      const bucket = slugIndex.get(s);
      if (bucket) for (const idx of bucket) candidateSet.add(idx);
    }
    // Exact All-Pairs Prefix Filtering for non-branch, non-slug matches:
    // - |words| < 2 cannot satisfy >=2 shared words.
    // - 2 <= |words| <= 5 requires >=2 shared words -> skipping the 1 highest-df word guarantees >=1 hit.
    // - |words| >= 6 requires >=3 shared words (since 2/6 < 0.35 Jaccard) -> skipping the 2 highest-df words guarantees >=1 hit.
    if (aTok.words.size >= 2) {
      const skip = aTok.words.size >= 6 ? 2 : 1;
      const sortedWords = [...aTok.words].sort(
        (x, y) => (wordIndex.get(x)?.length || 0) - (wordIndex.get(y)?.length || 0),
      );
      const probeLimit = sortedWords.length - skip;
      for (let i = 0; i < probeLimit; i++) {
        const bucket = wordIndex.get(sortedWords[i]);
        if (bucket) for (const idx of bucket) candidateSet.add(idx);
      }
    }

    let best = null;
    if (candidateSet.size > 0) {
      const candidates = [...candidateSet].sort((x, y) => x - y);
      for (const cIdx of candidates) {
        const canon = kept[cIdx];
        const bTok = keptToks[cIdx];

        let sharedBranches = null;
        for (const b of aTok.branchRefs) {
          if (bTok.branchRefs.has(b)) (sharedBranches ||= []).push(b);
        }

        let sharedSlugs = null;
        if (!sharedBranches) {
          for (const s of aTok.compoundSlugs) {
            if (bTok.compoundSlugs.has(s)) (sharedSlugs ||= []).push(s);
          }
        }

        let hit = null;
        if (sharedBranches) {
          hit = { score: 2 + sharedBranches.length, tokens: sharedBranches };
        } else {
          const sharedWords = [];
          for (const w of aTok.words) {
            if (bTok.words.has(w)) sharedWords.push(w);
          }
          const minSize = Math.min(aTok.words.size, bTok.words.size) || 1;
          const unionSize = (aTok.words.size + bTok.words.size - sharedWords.length) || 1;
          const overlap = sharedWords.length / minSize;
          const jaccard = sharedWords.length / unionSize;

          if (sharedSlugs && sharedWords.length >= 2) {
            hit = { score: 1.5 + overlap, tokens: [...new Set([...sharedSlugs, ...sharedWords])] };
          } else if ((sharedWords.length >= 3 && overlap >= 0.45) || (sharedWords.length >= 2 && jaccard >= 0.35)) {
            hit = { score: overlap + jaccard, tokens: sharedWords };
          }
        }

        if (hit && (!best || hit.score > best.score)) {
          best = { duplicate_id: item.id, canonical_id: canon.id, overlap_tokens: hit.tokens, score: hit.score };
        }
      }
    }

    if (best) {
      dups.push({ duplicate_id: best.duplicate_id, canonical_id: best.canonical_id, overlap_tokens: best.overlap_tokens });
    } else {
      const cIdx = kept.length;
      kept.push(item);
      keptToks.push(aTok);
      for (const b of aTok.branchRefs) indexAdd(branchIndex, b, cIdx);
      for (const s of aTok.compoundSlugs) indexAdd(slugIndex, s, cIdx);
      for (const w of aTok.words) indexAdd(wordIndex, w, cIdx);
    }
  }
  return dups;
}

export function analyzeSurface(items, opts = {}) {
  const list = normalizeItems(items);
  const now = opts.now || new Date().toISOString().slice(0, 10);
  const byChannel = {};
  let ungated = 0;
  const expiredDated = [];

  for (const it of list) {
    const ch = String(it.channel || 'default');
    if (!byChannel[ch]) byChannel[ch] = { total: 0, ungated: 0 };
    byChannel[ch].total++;
    const gates = Array.isArray(it.gates) ? it.gates : [];
    if (gates.length === 0) {
      ungated++;
      byChannel[ch].ungated++;
    }
    const d = extractItemDate(it);
    if (d && d < now) expiredDated.push(it.id);
  }

  return {
    schema: SCHEMA,
    date: now,
    surface: {
      total_human_surface: list.length,
      ungated_total: ungated,
      channels: byChannel,
      expired_dated: expiredDated,
    },
    risk_flags: detectRiskFlags(list),
    suspected_duplicates: findSuspectedDuplicates(list),
  };
}

function readLastTrendRow(trendPath) {
  if (!fs.existsSync(trendPath)) return null;
  const lines = fs.readFileSync(trendPath, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed && typeof parsed.total_human_surface === 'number') return parsed;
    } catch {
      // skip malformed line
    }
  }
  return null;
}

function parseCliArgs(argv) {
  const opts = { input: null, now: null, record: null, json: false };
  const take = (flag, idx) => {
    const val = argv[idx];
    if (!val || val.startsWith('--')) throw new Error(`Missing value for ${flag}`);
    return val;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input') opts.input = take(a, ++i);
    else if (a === '--now') {
      opts.now = take(a, ++i);
      if (!isValidIsoDate(opts.now)) throw new Error(`Invalid --now date (expected YYYY-MM-DD): ${opts.now}`);
    } else if (a === '--record') opts.record = take(a, ++i);
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: node scripts/attention-scan.mjs --input <queue.json|checklist.md> [--now YYYY-MM-DD] [--record trend.jsonl] [--json]');
      process.exit(0);
    } else throw new Error(`Unknown argument: ${a}`);
  }
  if (!opts.input) throw new Error('Required flag: --input <queue.json|checklist.md>');
  return opts;
}

export function appendTrendRowSafe(recordPath, row, fsApi = fs) {
  const resolvedRecord = path.resolve(recordPath);
  let existingLstat = null;
  try {
    existingLstat = fsApi.lstatSync(resolvedRecord, { bigint: true });
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (existingLstat && existingLstat.isSymbolicLink()) {
    throw new Error(`Refused to write --record through symlink: ${resolvedRecord}`);
  }
  const parentDir = path.dirname(resolvedRecord);
  fsApi.mkdirSync(parentDir, { recursive: true });
  const canonicalParent = fsApi.realpathSync(parentDir);
  const canonical = existingLstat
    ? fsApi.realpathSync(resolvedRecord)
    : path.join(canonicalParent, path.basename(resolvedRecord));
  if (PROTECTED_RECORD_RE.test(resolvedRecord) || PROTECTED_RECORD_RE.test(canonical)) {
    throw new Error(`Refused to write --record to protected path: ${resolvedRecord}`);
  }
  if (!existingLstat) {
    const createFlags = fsApi.constants.O_WRONLY | fsApi.constants.O_CREAT | fsApi.constants.O_EXCL | (fsApi.constants.O_NOFOLLOW || 0);
    const fd = fsApi.openSync(resolvedRecord, createFlags, 0o600);
    try {
      const payload = Buffer.from(JSON.stringify(row) + '\n', 'utf8');
      fsApi.writeSync(fd, payload, 0, payload.length, 0);
    } finally {
      fsApi.closeSync(fd);
    }
    return;
  }
  if (!existingLstat.isFile() || existingLstat.nlink !== 1n) {
    throw new Error(`Refused to write --record to non-regular or hard-linked file: ${resolvedRecord}`);
  }
  const openFlags = fsApi.constants.O_RDWR | (fsApi.constants.O_NOFOLLOW || 0);
  const fd = fsApi.openSync(resolvedRecord, openFlags);
  try {
    const fstat = fsApi.fstatSync(fd, { bigint: true });
    if (!fstat.isFile() || fstat.nlink !== 1n) {
      throw new Error(`Refused to write --record to non-regular or hard-linked descriptor: ${resolvedRecord}`);
    }
    if (fstat.dev !== existingLstat.dev || fstat.ino !== existingLstat.ino) {
      throw new Error(`Refused to write --record: file identity changed between stat and open: ${resolvedRecord}`);
    }
    const size = Number(fstat.size);
    let prefix = '';
    if (size > 0) {
      const tail = Buffer.alloc(1);
      fsApi.readSync(fd, tail, 0, 1, size - 1);
      if (tail[0] !== 0x0a) prefix = '\n';
    }
    const payload = Buffer.from(prefix + JSON.stringify(row) + '\n', 'utf8');
    fsApi.writeSync(fd, payload, 0, payload.length, size);
  } finally {
    fsApi.closeSync(fd);
  }
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  const raw = fs.readFileSync(opts.input, 'utf8');
  const items = opts.input.toLowerCase().endsWith('.md')
    ? parseMarkdownChecklist(raw)
    : normalizeItems(JSON.parse(raw));

  const report = analyzeSurface(items, { now: opts.now || undefined });
  report.delta_vs_prev = null;

  if (opts.record) {
    const resolvedRecord = path.resolve(opts.record);
    const prev = readLastTrendRow(resolvedRecord);
    if (prev) {
      report.delta_vs_prev = {
        prev_date: prev.date || null,
        total_human_surface: report.surface.total_human_surface - prev.total_human_surface,
        ungated_total: report.surface.ungated_total - (prev.ungated_total ?? 0),
      };
    }
    const row = {
      ts: new Date().toISOString(),
      date: report.date,
      total_human_surface: report.surface.total_human_surface,
      ungated_total: report.surface.ungated_total,
      risk_flags_count: report.risk_flags.length,
      suspected_duplicates_count: report.suspected_duplicates.length,
    };
    appendTrendRowSafe(resolvedRecord, row);
  }

  if (opts.json) console.log(JSON.stringify(report, null, 2));
  else {
    const s = report.surface;
    console.log(
      `Dark Cockpit Scan (${report.date}): total_human_surface=${s.total_human_surface} ` +
      `(ungated=${s.ungated_total}, expired=${s.expired_dated.length}) · ` +
      `risk_flags=${report.risk_flags.length} · suspected_duplicates=${report.suspected_duplicates.length}`,
    );
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  try {
    runCli();
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err?.message || String(err) }));
    process.exit(2);
  }
}
