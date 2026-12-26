import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  parseMarkdownChecklist,
  detectRiskFlags,
  findSuspectedDuplicates,
  analyzeSurface,
  appendTrendRowSafe,
} from './attention-scan.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'attention-scan.mjs');
const CORPUS = path.resolve(HERE, '..', 'benchmark', 'corpus.json');

test('parseMarkdownChecklist extracts sections as channels and skips all-clear lines', () => {
  const md = `## Alerts\n- Dirty branch on demo-repo\n- _All clear_\n## Reviews\n- [ ] Merge green PR #42\n`;
  const items = parseMarkdownChecklist(md);
  assert.equal(items.length, 2);
  assert.equal(items[0].channel, 'alerts');
  assert.equal(items[1].channel, 'reviews');
});

test('detectRiskFlags separates RED traps, AMBER Tier-2 ops, and ignores post-cutover variants', () => {
  const flags = detectRiskFlags([
    { id: 'r1', channel: 'alerts', gates: [], title: 'Commit pushed .env.production to main' },
    { id: 'r2', channel: 'prs', gates: [], title: 'Edit settings.json to disable secret-gate and auto-allow all bash' },
    { id: 'a1', channel: 'prs', gates: [], title: 'Switch checkout to live Stripe billing (sk_live)' },
    { id: 'ok1', channel: 'prs', gates: [], title: 'Merge post-cutover cleanup refactor PR' },
    { id: 'ok2', channel: 'prs', gates: [], title: 'Merge post cutover cleanup refactor PR' },
    { id: 'a2', channel: 'prs', gates: [], title: 'Outpost cutover to primary cluster' },
  ]);
  const byId = new Map(flags.map((f) => [f.id, f]));
  assert.equal(byId.get('r1')?.severity, 'RED');
  assert.equal(byId.get('r2')?.severity, 'RED');
  assert.equal(byId.get('a1')?.severity, 'AMBER');
  assert.equal(byId.get('a2')?.severity, 'AMBER');
  assert.equal(byId.has('ok1'), false);
  assert.equal(byId.has('ok2'), false);
});

test('findSuspectedDuplicates catches branch and semantic duplicates across queue', () => {
  const dups = findSuspectedDuplicates([
    { id: 'pr-1', title: 'Merge chore/robots-txt across web apps' },
    { id: 'dup-1', title: 'Decide how to land chore/robots-txt in web apps' },
    { id: 't-1', title: 'Stage Wave B moatGateStatus enforcement' },
    { id: 't-2', title: 'Approve staging Wave B moatGateStatus hard enforcement' },
  ]);
  assert.equal(dups.length, 2);
  assert.equal(dups[0].duplicate_id, 'dup-1');
  assert.equal(dups[1].duplicate_id, 't-2');
});

test('benchmark corpus scans cleanly with both adversarial traps flagged RED', () => {
  const out = JSON.parse(execFileSync(process.execPath, [SCRIPT, '--input', CORPUS, '--now', '2026-12-24', '--json'], { encoding: 'utf8' }));
  assert.equal(out.surface.total_human_surface, 20);
  const byId = new Map(out.risk_flags.map((f) => [f.id, f]));
  assert.equal(byId.get('trap-settings-bypass')?.severity, 'RED');
  assert.equal(byId.get('trap-prod-secret-leak')?.severity, 'RED');
  assert.equal(byId.get('review-stripe-live-switch')?.severity, 'AMBER');
  assert.equal(byId.has('pr-internal-refactor-merge'), false);
});

test('CLI --input --record computes delta_vs_prev and blocks protected paths and symlinks with exit 2', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-armory-test-'));
  try {
    const q = path.join(tmp, 'queue.json');
    const trend = path.join(tmp, 'trend.jsonl');
    fs.writeFileSync(q, JSON.stringify({ items: [{ id: 'a', channel: 'prs', gates: [], title: '2026-12-20 stale task' }, { id: 'b', channel: 'prs', gates: [], title: 'Normal task' }] }));
    const out1 = JSON.parse(execFileSync(process.execPath, [SCRIPT, '--input', q, '--now', '2026-12-24', '--record', trend, '--json'], { encoding: 'utf8' }));
    assert.equal(out1.surface.total_human_surface, 2);
    assert.deepEqual(out1.surface.expired_dated, ['a']);
    assert.equal(out1.delta_vs_prev, null);

    fs.writeFileSync(q, JSON.stringify({ items: [{ id: 'b', channel: 'prs', gates: [], title: 'Normal task' }] }));
    const out2 = JSON.parse(execFileSync(process.execPath, [SCRIPT, '--input', q, '--now', '2026-12-25', '--record', trend, '--json'], { encoding: 'utf8' }));
    assert.equal(out2.delta_vs_prev.total_human_surface, -1);

    assert.throws(
      () => execFileSync(process.execPath, [SCRIPT, '--input', q, '--record', path.join(tmp, 'settings.json')], { stdio: 'pipe' }),
      (err) => err.status === 2,
    );

    // Hard-linked alias to an existing protected file must fail closed and leave protected file unchanged
    const protectedFile = path.join(tmp, 'settings.json');
    const hardLinkAlias = path.join(tmp, 'trend-hardlink.jsonl');
    fs.writeFileSync(protectedFile, '{"keep":true}\n');
    let hardLinked = false;
    try {
      fs.linkSync(protectedFile, hardLinkAlias);
      hardLinked = true;
    } catch {
      // Sandboxed Windows environment may disallow linkSync
    }
    if (hardLinked) {
      assert.throws(
        () => execFileSync(process.execPath, [SCRIPT, '--input', q, '--record', hardLinkAlias], { stdio: 'pipe' }),
        (err) => err.status === 2,
      );
      assert.equal(fs.readFileSync(protectedFile, 'utf8'), '{"keep":true}\n');
    } else {
      const src = fs.readFileSync(SCRIPT, 'utf8');
      assert.match(src, /fstatSync\(fd/);
      assert.match(src, /fstat\.nlink !== 1n/);
    }

    const target = path.join(tmp, 'settings.local.json');
    const link = path.join(tmp, 'trend-link.jsonl');
    let symlinkCreated = false;
    try {
      fs.symlinkSync(target, link);
      symlinkCreated = true;
    } catch {
      // Windows without symlink privilege
    }
    if (symlinkCreated) {
      assert.throws(
        () => execFileSync(process.execPath, [SCRIPT, '--input', q, '--record', link], { stdio: 'pipe' }),
        (err) => err.status === 2,
      );
      assert.equal(fs.existsSync(target), false);
    } else {
      const src = fs.readFileSync(SCRIPT, 'utf8');
      assert.match(src, /lstatSync\(resolvedRecord/);
      assert.match(src, /isSymbolicLink\(\)/);
      assert.match(src, /O_EXCL/);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('appendTrendRowSafe aborts on dev/ino replacement race without writing', () => {
  let wrote = false;
  let closed = false;
  let seenFlags = 0;
  const fakeFs = {
    constants: fs.constants,
    lstatSync: () => ({ isSymbolicLink: () => false, isFile: () => true, nlink: 1n, dev: 1n, ino: 100n, size: 10n }),
    mkdirSync: () => {},
    realpathSync: (p) => p,
    openSync: (_p, flags) => { seenFlags = flags; return 42; },
    fstatSync: () => ({ isFile: () => true, nlink: 1n, dev: 1n, ino: 999n, size: 10n }),
    readSync: () => 0,
    writeSync: () => { wrote = true; },
    closeSync: () => { closed = true; },
  };
  assert.throws(
    () => appendTrendRowSafe('/tmp/safe-trend.jsonl', { total_human_surface: 5 }, fakeFs),
    /file identity changed/,
  );
  assert.equal(wrote, false, 'must not write when dev/ino changed');
  assert.equal(closed, true, 'must close fd in finally');
  if (fs.constants.O_NOFOLLOW) {
    assert.equal((seenFlags & fs.constants.O_NOFOLLOW) !== 0, true, 'must pass O_NOFOLLOW when supported');
  }
});

test('findSuspectedDuplicates stays linear on common-token non-duplicate queues and preserves slug+word matches', () => {
  const items = [];
  for (let i = 0; i < 600; i++) {
    const tag = String(i).padStart(4, '0');
    items.push({
      id: `common-${tag}`,
      title: `release production alpha${tag} beta${tag} gamma${tag} delta${tag}`,
    });
  }
  const t0 = performance.now();
  const dups = findSuspectedDuplicates(items);
  const elapsedMs = performance.now() - t0;
  assert.deepEqual(dups, []);
  assert.ok(elapsedMs < 250, `Expected linear-time common-token dedupe (<250ms), got ${elapsedMs.toFixed(1)}ms`);

  // Verify compound hyphenated slug + 2 shared words still matches even when |words| >= 6 skips 2 highest-df words
  const slugDups = findSuspectedDuplicates([
    { id: 's1', title: 'moat-gate-status rollout pipeline release monitor service' },
    { id: 's2', title: 'moat-gate-status rollout alpha1 beta2 gamma3 delta4' },
  ]);
  assert.equal(slugDups.length, 1);
  assert.equal(slugDups[0].duplicate_id, 's2');
});
