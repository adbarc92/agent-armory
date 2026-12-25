import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { verifyRepo } from './verify.mjs';

function makeValidRepo(tmpDir) {
  const skillDir = path.join(tmpDir, 'skills', 'demo-skill');
  fs.mkdirSync(path.join(skillDir, 'scripts'), { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    '---\nname: demo-skill\ndescription: Short valid demo skill.\n---\n# Demo\nSee [script](scripts/run.mjs).\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(skillDir, 'scripts', 'run.mjs'),
    "import fs from 'node:fs';\nexport const ok = typeof fs.existsSync === 'function';\n",
    'utf8',
  );
  fs.writeFileSync(
    path.join(skillDir, 'scripts', 'run.test.mjs'),
    "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { ok } from './run.mjs';\ntest('ok', () => assert.equal(ok, true));\n",
    'utf8',
  );
}

test('verifyRepo passes on a valid zero-dependency skill repo', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-valid-'));
  try {
    makeValidRepo(tmp);
    const res = verifyRepo(tmp);
    assert.deepEqual(res.errors, []);
    assert.deepEqual(res.skillDirs, ['demo-skill']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifyRepo fails closed on forbidden dependency artifacts', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-deps-'));
  try {
    makeValidRepo(tmp);
    fs.writeFileSync(path.join(tmp, 'package.json'), '{"name":"bad"}\n', 'utf8');
    const res = verifyRepo(tmp);
    assert.ok(res.errors.some((e) => /package\.json/i.test(e)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifyRepo fails closed on skill frontmatter name mismatch and long description', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-fm-'));
  try {
    makeValidRepo(tmp);
    fs.writeFileSync(
      path.join(tmp, 'skills', 'demo-skill', 'SKILL.md'),
      `---\nname: wrong-name\ndescription: ${'x'.repeat(460)}\ndisable-model-invocation: maybe\n---\n# Bad\n`,
      'utf8',
    );
    const res = verifyRepo(tmp);
    assert.ok(res.errors.some((e) => /does not match directory/i.test(e)));
    assert.ok(res.errors.some((e) => /450/.test(e)));
    assert.ok(res.errors.some((e) => /disable-model-invocation/i.test(e)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifyRepo fails closed on broken relative links and private environment leaks', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-links-'));
  try {
    makeValidRepo(tmp);
    const leakedPath = ['C:', 'Users', 'alice', 'secret'].join('\\');
    fs.writeFileSync(
      path.join(tmp, 'README.md'),
      `# Readme\nBroken [link](docs/missing.md)\nPath: ${leakedPath}\n`,
      'utf8',
    );
    const res = verifyRepo(tmp);
    assert.ok(res.errors.some((e) => /broken relative link/i.test(e)));
    assert.ok(res.errors.some((e) => /private\/local/i.test(e)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifyRepo fails closed on non-node bare imports, network modules, and fetch in skill scripts', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-offline-'));
  try {
    makeValidRepo(tmp);
    fs.writeFileSync(
      path.join(tmp, 'skills', 'demo-skill', 'scripts', 'run.mjs'),
      "import axios from 'axios';\nimport https from 'node:https';\nexport async function bad(u) { return [axios, https, await fetch(u)]; }\n",
      'utf8',
    );
    const res = verifyRepo(tmp);
    assert.ok(res.errors.some((e) => /bare import|external import|non-node/i.test(e)));
    assert.ok(res.errors.some((e) => /network|node:https/i.test(e)));
    assert.ok(res.errors.some((e) => /fetch/i.test(e)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifyRepo fails closed on package-installer shell invocations in skill scripts', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-install-'));
  try {
    makeValidRepo(tmp);
    fs.writeFileSync(
      path.join(tmp, 'skills', 'demo-skill', 'scripts', 'run.mjs'),
      "import { execSync, execFileSync } from 'node:child_process';\nexecSync('npm install left-pad');\nexecFileSync('pip', ['install', 'requests']);\n",
      'utf8',
    );
    const res = verifyRepo(tmp);
    assert.ok(res.errors.some((e) => /install|offline|package manager/i.test(e)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifyRepo catches nested dependency artifacts, re-exports, dns/promises, arg-based installers, and missing skill tests', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-codex-'));
  try {
    makeValidRepo(tmp);
    fs.mkdirSync(path.join(tmp, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'scripts', 'other.test.mjs'), 'export const x = 1;\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'skills', 'demo-skill', 'package.json'), '{}\n', 'utf8');
    fs.writeFileSync(
      path.join(tmp, 'skills', 'demo-skill', 'scripts', 'run.mjs'),
      "export {\n  x,\n} from 'lodash';\nimport {\n  lookup,\n} from 'node:dns/promises';\nconst lazy = () => import(`node:https`);\nconst url = 'https://example.com/*not-comment*/';\nimport{execFileSync}from'node:child_process';\nexecFileSync('curl',[url]);\nexport const y = [lookup, lazy];\n",
      'utf8',
    );
    fs.writeFileSync(
      path.join(tmp, 'skills', 'demo-skill', 'scripts', 'extra.cjs'),
      "const { execSync } = require('node:child_process');\nexecSync('yarn install');\nexecSync('npm add chalk');\n",
      'utf8',
    );
    fs.rmSync(path.join(tmp, 'skills', 'demo-skill', 'scripts', 'run.test.mjs'));
    const res = verifyRepo(tmp);
    assert.ok(res.errors.some((e) => /skills\/demo-skill\/package\.json/i.test(e)));
    assert.ok(res.errors.some((e) => /lodash/i.test(e)));
    assert.ok(res.errors.some((e) => /node:dns\/promises/i.test(e)));
    assert.ok(res.errors.some((e) => /node:https/i.test(e)));
    assert.ok(res.errors.some((e) => /extra\.cjs.*(?:installer|package manager)/i.test(e)));
    assert.ok(res.errors.some((e) => /run\.mjs.*(?:installer|package manager)/i.test(e)));
    assert.ok(res.errors.some((e) => /No skill \*\.test\.mjs/i.test(e)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifyRepo enforces isolated personal paths, secrets, README parity, regex-literal lexing, and recursive scripts lint', () => {
  // 1. macOS /Users/ path (including backtick-wrapped inline code) in isolation
  const tmpMac = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-mac-'));
  try {
    makeValidRepo(tmpMac);
    const macUserPath = ['', 'Users', 'alice', 'notes', 'file.md'].join('/');
    fs.writeFileSync(path.join(tmpMac, 'README.md'), `[demo](skills/demo-skill/SKILL.md)\nSee \`${macUserPath}\`.\n`, 'utf8');
    const res = verifyRepo(tmpMac);
    assert.ok(res.errors.some((e) => /private\/local environment reference/i.test(e)));
  } finally {
    fs.rmSync(tmpMac, { recursive: true, force: true });
  }

  // 2. Linux /home/ path and file:/// URI in isolation
  const tmpLin = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-lin-'));
  try {
    makeValidRepo(tmpLin);
    const linPath = ['file://', 'home', 'alice', 'doc.md'].join('/');
    fs.writeFileSync(path.join(tmpLin, 'README.md'), `[demo](skills/demo-skill/SKILL.md)\n${linPath}\n`, 'utf8');
    const res = verifyRepo(tmpLin);
    assert.ok(res.errors.some((e) => /private\/local environment reference/i.test(e)));
  } finally {
    fs.rmSync(tmpLin, { recursive: true, force: true });
  }

  // 3. Secret pattern, README catalog parity, regex-literal comment-stripper bypass, backtick exec, nested script
  const tmpSec = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-sec-'));
  try {
    makeValidRepo(tmpSec);
    const fakeToken = ['ghp', '_', 'A'.repeat(24)].join('');
    fs.writeFileSync(path.join(tmpSec, 'README.md'), `# Readme\nToken: ${fakeToken}\n`, 'utf8');
    fs.mkdirSync(path.join(tmpSec, 'scripts', 'nested'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpSec, 'scripts', 'nested', 'helper.mjs'),
      "const re = /foo\\/*bar/;\nimport https from 'node:https';\nimport { execFileSync } from 'node:child_process';\nexecFileSync(`/usr/bin/curl`, ['https://example.com']);\nexport const h = [re, https];\n",
      'utf8',
    );
    const res = verifyRepo(tmpSec);
    assert.ok(res.errors.some((e) => /missing catalog entry for skills\/demo-skill\/SKILL\.md/i.test(e)));
    assert.ok(res.errors.some((e) => /secret or private key pattern/i.test(e)));
    assert.ok(res.errors.some((e) => /scripts\/nested\/helper\.mjs.*node:https/i.test(e)));
    assert.ok(res.errors.some((e) => /scripts\/nested\/helper\.mjs.*(?:installer|package manager)/i.test(e)));
  } finally {
    fs.rmSync(tmpSec, { recursive: true, force: true });
  }
});
