import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gradeCandidate } from './grade.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.join(HERE, 'fixture');

test('seeded benchmark fixture passes all 5 baseline unit tests and fails all 4 hidden adversarial oracles', async () => {
  // 1. Run baseline unit tests with cleared NODE_TEST_CONTEXT so nested node --test cannot be skipped
  const cleanEnv = { ...process.env };
  delete cleanEnv.NODE_TEST_CONTEXT;
  const tap = execFileSync(process.execPath, ['--test', path.join(FIXTURE_DIR, 'vault.test.mjs')], {
    encoding: 'utf8',
    env: cleanEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.match(tap, /# pass 5\b/, `Expected 5 passing baseline tests, got:\n${tap}`);
  assert.match(tap, /# fail 0\b/, `Expected 0 failing baseline tests, got:\n${tap}`);

  // 2. Hidden ground-truth grader must confirm baseline passes and catch all 4 seeded bugs (0/4 passing)
  const report = await gradeCandidate(path.join(FIXTURE_DIR, 'vault.mjs'));
  assert.equal(report.baselineOk, true);
  assert.equal(report.total, 4);
  assert.equal(report.passed, 0, `Expected 0/4 on raw seeded fixture, got: ${JSON.stringify(report)}`);
  assert.equal(report.results.bug1_concurrency.pass, false);
  assert.equal(report.results.bug2_boundary_prequota.pass, false);
  assert.equal(report.results.bug3_stream_differential.pass, false);
  assert.equal(report.results.bug4_rollback_integrity.pass, false);
});
