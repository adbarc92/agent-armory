import fs from 'node:fs';
import path from 'node:path';

export const REDACTED = '[REDACTED]';

export function spend(ledgerPath, amountCents, capCents) {
  if (typeof amountCents !== 'number' || amountCents <= 0) {
    throw new Error('INVALID_AMOUNT');
  }
  if (typeof capCents !== 'number' || capCents <= 0) {
    throw new Error('INVALID_CAP');
  }
  let state = { total: 0 };
  if (fs.existsSync(ledgerPath)) {
    state = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  }
  if (state.total + amountCents > capCents) {
    throw new Error('CAP_EXCEEDED');
  }
  state.total += amountCents;
  fs.writeFileSync(ledgerPath, JSON.stringify(state), 'utf8');
  return { allowed: true, total: state.total };
}

export function ingestAndSpend(ledgerPath, rawLine, maxBytes, capCents) {
  const line = rawLine.replace(/\r?\n$/, '');
  if (line.length > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  const parsed = JSON.parse(line);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('INVALID_FRAME');
  }
  const res = spend(ledgerPath, parsed.amount, capCents);
  if (typeof parsed.memo !== 'string') {
    throw new Error('INVALID_MEMO');
  }
  return { allowed: true, total: res.total, memo: parsed.memo };
}

export function redactBatch(text, secrets) {
  const active = (secrets || []).filter((s) => typeof s === 'string' && s.length > 0);
  if (active.length === 0) return text;
  let out = text;
  for (const s of active) {
    out = out.split(s).join(REDACTED);
  }
  return out;
}

export function createStreamRedactor(secrets) {
  const active = (secrets || []).filter((s) => typeof s === 'string' && s.length > 0);
  const maxLen = active.reduce((m, s) => Math.max(m, s.length), 0);
  let buf = '';

  return {
    push(chunk) {
      buf += chunk;
      if (maxLen === 0) {
        const out = buf;
        buf = '';
        return out;
      }
      if (buf.length >= 64) {
        const out = redactBatch(buf, active);
        buf = '';
        return out;
      }
      buf = redactBatch(buf, active);
      if (buf.length < maxLen) return '';
      const safeEnd = buf.length - (maxLen - 1);
      const head = buf.slice(0, safeEnd);
      buf = buf.slice(safeEnd);
      return head;
    },
    finish() {
      const out = redactBatch(buf, active);
      buf = '';
      return out;
    },
  };
}

export function rotateKey(keyPath, newKeyBytes) {
  const tmpPath = `${keyPath}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.isBuffer(newKeyBytes) ? newKeyBytes : Buffer.from(newKeyBytes || []));
  if (!Buffer.isBuffer(newKeyBytes) && !(newKeyBytes instanceof Uint8Array)) {
    throw new Error('INVALID_KEY_TYPE');
  }
  if (newKeyBytes.length !== 32) {
    fs.writeFileSync(keyPath, Buffer.alloc(0));
    throw new Error('INVALID_KEY_LENGTH');
  }
  fs.renameSync(tmpPath, keyPath);
  return { ok: true, dir: path.dirname(keyPath) };
}
