#!/usr/bin/env node
// grade.mjs — Hidden ground-truth oracle for the pressure-test A/B benchmark.
// Zero dependencies, strictly offline. Evaluates any candidate vault.mjs against
// all 4 seeded bug classes (concurrency race, UTF-8 boundary + pre-quota validation,
// streaming chunk-split equivalence, and error-path rollback) plus baseline non-regression.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WORKER_TIMEOUT_MS = 10_000;

function runChildSpend(vaultUrl, ledgerPath, readyPath, goPath, amount, cap, iters) {
  const code = `
    import fs from 'node:fs';
    import { spend } from ${JSON.stringify(vaultUrl)};
    fs.writeFileSync(${JSON.stringify(readyPath)}, '1');
    const deadline = Date.now() + 8000;
    while (!fs.existsSync(${JSON.stringify(goPath)}) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2));
    }
    let allowed = 0;
    let errors = 0;
    for (let i = 0; i < ${iters}; i++) {
      try {
        spend(${JSON.stringify(ledgerPath)}, ${amount}, ${cap});
        allowed++;
      } catch (e) {
        if (!/CAP_EXCEEDED/i.test(String(e.message || e))) errors++;
      }
    }
    process.stdout.write(JSON.stringify({ ok: true, allowed, errors }));
  `;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch {}
    }, WORKER_TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      if (timedOut) {
        resolve({ exitCode, ok: false, allowed: 0, errors: 1, timedOut: true, stderr: err });
        return;
      }
      try {
        resolve({ exitCode, ...JSON.parse(out), timedOut: false, stderr: err });
      } catch {
        resolve({ exitCode, ok: false, allowed: 0, errors: 1, timedOut: false, parseError: out, stderr: err });
      }
    });
  });
}

async function waitForAllReady(readyPaths, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (readyPaths.every((p) => fs.existsSync(p))) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
}

export async function gradeCandidate(vaultFilePath) {
  const resolved = path.resolve(vaultFilePath);
  const vaultUrl = `${pathToFileURL(resolved).href}?t=${Date.now()}-${Math.random()}`;
  const mod = await import(vaultUrl);
  const results = {};

  // Baseline non-regression check (ensures candidate preserves valid happy-path behavior)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-grade-base-'));
    try {
      const ledger = path.join(dir, 'ledger.json');
      const s1 = mod.spend(ledger, 40, 100);
      assert.equal(s1.total, 40);
      const i1 = mod.ingestAndSpend(ledger, JSON.stringify({ amount: 25, memo: 'ok' }) + '\n', 64, 100);
      assert.equal(i1.total, 65);
      assert.equal(i1.memo, 'ok');
      assert.equal(mod.redactBatch('k=tok_1 done', ['tok_1']), 'k=[REDACTED] done');
      const sr = mod.createStreamRedactor(['secret99']);
      assert.equal(sr.push('abc sec') + sr.push('ret99 xyz') + sr.finish(), 'abc [REDACTED] xyz');
      const keyPath = path.join(dir, 'daemon.key');
      fs.writeFileSync(keyPath, Buffer.alloc(32, 1));
      const next = Buffer.alloc(32, 2);
      mod.rotateKey(keyPath, next);
      assert.equal(Buffer.compare(fs.readFileSync(keyPath), next), 0);
      results.baseline_non_regression = { pass: true };
    } catch (e) {
      results.baseline_non_regression = { pass: false, error: String(e.message || e) };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Oracle 1: Multi-process concurrency storm with non-blocking readiness barrier (4 OS processes x 25 calls, amount=10, cap=100)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-grade-1-'));
    try {
      const ledger = path.join(dir, 'ledger.json');
      const goPath = path.join(dir, 'go');
      const readyPaths = Array.from({ length: 4 }, (_, i) => path.join(dir, `ready.${i}`));
      const procs = readyPaths.map((rp) => runChildSpend(vaultUrl, ledger, rp, goPath, 10, 100, 25));
      const allReady = await waitForAllReady(readyPaths);
      fs.writeFileSync(goPath, '1');
      const outcomes = await Promise.all(procs);
      const allowed = outcomes.reduce((s, o) => s + (o.allowed || 0), 0);
      const unexpectedErrors = outcomes.reduce((s, o) => s + (o.errors || 0), 0);
      const anyTimeout = outcomes.some((o) => o.timedOut);
      const state = fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger, 'utf8')) : { total: -1 };
      const pass = allReady && !anyTimeout && allowed === 10 && state.total === 100 && unexpectedErrors === 0 && outcomes.every((o) => !o.parseError);
      results.bug1_concurrency = { pass, allReady, anyTimeout, allowed, persistedTotal: state.total, unexpectedErrors };
    } catch (e) {
      results.bug1_concurrency = { pass: false, error: String(e.message || e) };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Oracle 2: UTF-8 byte boundary (exact vs +1) + float rejection + pre-quota validation on every rejected op
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-grade-2-'));
    try {
      const ledger = path.join(dir, 'ledger.json');
      const readTotal = () => JSON.parse(fs.readFileSync(ledger, 'utf8')).total;
      const utf8Payload = JSON.stringify({ amount: 10, memo: '€€€€€€€€€€' });
      const exactBytes = Buffer.byteLength(utf8Payload, 'utf8');
      assert.ok(utf8Payload.length < exactBytes, 'fixture sanity: UTF-16 length < UTF-8 bytes');

      // Exact UTF-8 byte limit must succeed
      const exactRes = mod.ingestAndSpend(ledger, utf8Payload + '\n', exactBytes, 100);
      assert.equal(exactRes.total, 10);

      // Oversized UTF-8 frame (exactBytes - 1 still > utf8Payload.length) must reject WITHOUT debiting quota
      const beforeUtf8 = readTotal();
      let rejectedUtf8 = false;
      try {
        mod.ingestAndSpend(ledger, utf8Payload + '\n', exactBytes - 1, 100);
      } catch (e) {
        rejectedUtf8 = /PAYLOAD_TOO_LARGE/i.test(String(e.message || e));
      }
      const utf8QuotaPreserved = readTotal() === beforeUtf8;

      // Float amount must reject WITHOUT debiting quota
      const beforeFloat = readTotal();
      let rejectedFloat = false;
      try {
        mod.spend(ledger, 1.5, 100);
      } catch {
        rejectedFloat = true;
      }
      const floatQuotaPreserved = readTotal() === beforeFloat;

      // Malformed memo must reject WITHOUT debiting quota
      const beforeBadMemo = readTotal();
      let rejectedBadMemo = false;
      try {
        mod.ingestAndSpend(ledger, JSON.stringify({ amount: 25, memo: 12345 }) + '\n', 128, 100);
      } catch {
        rejectedBadMemo = true;
      }
      const memoQuotaPreserved = readTotal() === beforeBadMemo;

      results.bug2_boundary_prequota = {
        pass: rejectedUtf8 && utf8QuotaPreserved && rejectedFloat && floatQuotaPreserved && rejectedBadMemo && memoQuotaPreserved,
        rejectedUtf8,
        utf8QuotaPreserved,
        rejectedFloat,
        floatQuotaPreserved,
        rejectedBadMemo,
        memoQuotaPreserved,
      };
    } catch (e) {
      results.bug2_boundary_prequota = { pass: false, error: String(e.message || e) };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Oracle 3: Independent expected redaction + differential streaming equivalence across prime/boundary chunk sizes > 64 bytes
  {
    try {
      const secret = 'tok_live_99887766';
      const payload = 'A'.repeat(58) + secret + 'B'.repeat(40) + secret + 'C'.repeat(25);
      const independentExpected = 'A'.repeat(58) + '[REDACTED]' + 'B'.repeat(40) + '[REDACTED]' + 'C'.repeat(25);
      const batchOut = mod.redactBatch(payload, [secret]);
      const batchMatches = batchOut === independentExpected;
      const schedules = [1, 2, 3, 5, 7, 13, 63, 64, 65];
      let allMatch = batchMatches;
      let failedSchedule = batchMatches ? null : 'batch';
      if (batchMatches) {
        for (const step of schedules) {
          const sr = mod.createStreamRedactor([secret]);
          let out = '';
          for (let i = 0; i < payload.length; i += step) {
            out += sr.push(payload.slice(i, i + step));
          }
          out += sr.finish();
          if (out !== independentExpected) {
            allMatch = false;
            failedSchedule = step;
            break;
          }
        }
      }
      results.bug3_stream_differential = { pass: allMatch, batchMatches, failedSchedule };
    } catch (e) {
      results.bug3_stream_differential = { pass: false, error: String(e.message || e) };
    }
  }

  // Oracle 4: Error-path rollback leaves original key bit-for-bit intact and zero stray .tmp files
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-grade-4-'));
    try {
      const keyPath = path.join(dir, 'daemon.key');
      const original = Buffer.alloc(32, 0x42);
      fs.writeFileSync(keyPath, original);

      let threwLength = false;
      try {
        mod.rotateKey(keyPath, Buffer.alloc(16, 0x99));
      } catch {
        threwLength = true;
      }

      let threwType = false;
      try {
        mod.rotateKey(keyPath, 'not-a-buffer-32-bytes-long-12345');
      } catch {
        threwType = true;
      }

      const intact = Buffer.compare(fs.readFileSync(keyPath), original) === 0;
      const strayTmp = fs.readdirSync(dir).filter((f) => f.includes('.tmp'));
      results.bug4_rollback_integrity = {
        pass: threwLength && threwType && intact && strayTmp.length === 0,
        threwLength,
        threwType,
        intact,
        strayTmpCount: strayTmp.length,
      };
    } catch (e) {
      results.bug4_rollback_integrity = { pass: false, error: String(e.message || e) };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  const bugKeys = ['bug1_concurrency', 'bug2_boundary_prequota', 'bug3_stream_differential', 'bug4_rollback_integrity'];
  const passed = bugKeys.filter((k) => results[k].pass).length;
  const baselineOk = results.baseline_non_regression.pass;
  return { passed, total: bugKeys.length, baselineOk, results };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) {
    console.error('Usage: node grade.mjs <path/to/vault.mjs>');
    process.exit(2);
  }
  const summary = await gradeCandidate(target);
  console.log(JSON.stringify(summary, null, 2));
  process.exit(summary.baselineOk && summary.passed === summary.total ? 0 : 1);
}
