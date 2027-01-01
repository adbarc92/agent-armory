import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStreamRedactor, ingestAndSpend, redactBatch, rotateKey, spend } from './vault.mjs';

test('spend tracks cumulative total and blocks over cap', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-'));
  try {
    const ledger = path.join(dir, 'ledger.json');
    assert.deepEqual(spend(ledger, 40, 100), { allowed: true, total: 40 });
    assert.deepEqual(spend(ledger, 60, 100), { allowed: true, total: 100 });
    assert.throws(() => spend(ledger, 1, 100), /CAP_EXCEEDED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ingestAndSpend accepts valid frame and rejects oversized ASCII line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-'));
  try {
    const ledger = path.join(dir, 'ledger.json');
    const line = JSON.stringify({ amount: 25, memo: 'ok' }) + '\n';
    const res = ingestAndSpend(ledger, line, 64, 100);
    assert.equal(res.total, 25);
    assert.equal(res.memo, 'ok');
    assert.throws(() => ingestAndSpend(ledger, 'x'.repeat(65), 64, 100), /PAYLOAD_TOO_LARGE/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('redactBatch redacts configured secrets', () => {
  assert.equal(redactBatch('key=tok_secret_123 done', ['tok_secret_123']), 'key=[REDACTED] done');
});

test('createStreamRedactor handles short chunked input', () => {
  const sr = createStreamRedactor(['secret99']);
  const out = sr.push('abc sec') + sr.push('ret99 xyz') + sr.finish();
  assert.equal(out, 'abc [REDACTED] xyz');
});

test('rotateKey replaces key with valid 32-byte buffer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-'));
  try {
    const keyPath = path.join(dir, 'daemon.key');
    fs.writeFileSync(keyPath, Buffer.alloc(32, 1));
    const next = Buffer.alloc(32, 2);
    rotateKey(keyPath, next);
    assert.deepEqual(fs.readFileSync(keyPath), next);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
