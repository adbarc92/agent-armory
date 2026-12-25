import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { installSkills, resolveTargetDir } from './install.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const INSTALL_CLI = path.join(HERE, 'install.mjs');

test('resolveTargetDir maps agents, claude, codex, project, and explicit --dest', () => {
  const fakeHome = path.join(os.tmpdir(), 'armory-home');
  const fakeCwd = path.join(os.tmpdir(), 'armory-cwd');
  assert.equal(resolveTargetDir('agents', { homeDir: fakeHome }), path.join(fakeHome, '.agents', 'skills'));
  assert.equal(resolveTargetDir('claude', { homeDir: fakeHome }), path.join(fakeHome, '.claude', 'skills'));
  assert.equal(resolveTargetDir('codex', { homeDir: fakeHome }), path.join(fakeHome, '.codex', 'skills'));
  assert.equal(resolveTargetDir('project', { cwd: fakeCwd }), path.join(fakeCwd, '.agents', 'skills'));
  assert.equal(resolveTargetDir('agents', { dest: fakeCwd }), path.resolve(fakeCwd));
  assert.throws(() => resolveTargetDir('unknown'), /Unknown --target/);
});

test('installSkills verifies repo first, supports --dry-run, installs cleanly, and requires --force to overwrite', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-inst-'));
  try {
    const dest = path.join(tmp, 'skills');
    const dry = installSkills({ rootDir: ROOT, skills: ['reframe'], dest, dryRun: true });
    assert.equal(dry.installed.length, 1);
    assert.equal(dry.installed[0].dryRun, true);
    assert.equal(fs.existsSync(path.join(dest, 'reframe')), false);

    const real = installSkills({ rootDir: ROOT, skills: ['reframe', 'dark-cockpit'], dest });
    assert.equal(real.installed.length, 2);
    assert.equal(fs.existsSync(path.join(dest, 'reframe', 'SKILL.md')), true);
    assert.equal(fs.existsSync(path.join(dest, 'dark-cockpit', 'scripts', 'attention-scan.mjs')), true);

    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe'], dest }),
      /already exists/,
    );

    const forced = installSkills({ rootDir: ROOT, skills: ['reframe'], dest, force: true });
    assert.equal(forced.installed[0].overwritten, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installSkills rejects path traversal skill names, unknown skills, and failing repo verification', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-inst-bad-'));
  try {
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['../scripts'], dest: tmp }),
      /Unknown or invalid skill/,
    );
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['does-not-exist'], dest: tmp }),
      /Unknown or invalid skill/,
    );

    assert.throws(
      () => installSkills({ rootDir: ROOT, all: true, skills: ['reframe'], dest: tmp }),
      /Cannot combine --all with --skill/,
    );

    // Pre-flight validation prevents partial installs when a later skill already exists
    const atomicDest = path.join(tmp, 'atomic');
    installSkills({ rootDir: ROOT, skills: ['dark-cockpit'], dest: atomicDest });
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe', 'dark-cockpit'], dest: atomicDest }),
      /already exists/,
    );
    assert.equal(fs.existsSync(path.join(atomicDest, 'reframe')), false);

    // Root path dry-run works cleanly on both Windows and POSIX
    const fsRoot = path.parse(tmp).root;
    const rootDry = installSkills({ rootDir: ROOT, skills: ['reframe'], dest: fsRoot, dryRun: true });
    assert.equal(rootDry.installed[0].destination, path.join(fsRoot, 'reframe'));

    const badRepo = path.join(tmp, 'bad-repo');
    fs.mkdirSync(path.join(badRepo, 'skills', 'broken'), { recursive: true });
    fs.writeFileSync(path.join(badRepo, 'package.json'), '{}', 'utf8');
    assert.throws(
      () => installSkills({ rootDir: badRepo, all: true, dest: path.join(tmp, 'out') }),
      /Repository verification failed/,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('install CLI --list --json and --all --dest work end-to-end', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-cli-'));
  try {
    const listed = JSON.parse(
      execFileSync(process.execPath, [INSTALL_CLI, '--list', '--json'], { encoding: 'utf8' }),
    );
    assert.ok(listed.skills.length >= 4);
    assert.ok(listed.skills.some((s) => s.name === 'x-brief'));

    const dest = path.join(tmp, 'installed');
    const out = JSON.parse(
      execFileSync(process.execPath, [INSTALL_CLI, '--all', '--dest', dest, '--json'], { encoding: 'utf8' }),
    );
    assert.equal(out.installed.length, listed.skills.length);
    for (const item of out.installed) {
      assert.equal(fs.existsSync(path.join(item.destination, 'SKILL.md')), true);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
