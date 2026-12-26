import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { installSkills, resolveTargetDir, writeAllSync } from './install.mjs';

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

test('installSkills rejects path traversal, overlapping dest, non-directory collisions, and failing repo verification', () => {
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

    // Root path dry-run works cleanly on both Windows and POSIX (even when / is an ancestor of ROOT)
    const fsRoot = path.parse(ROOT).root;
    const rootDry = installSkills({ rootDir: ROOT, skills: ['reframe'], dest: fsRoot, dryRun: true });
    assert.equal(rootDry.installed[0].destination, path.join(fsRoot, 'reframe'));

    // Reject overlapping destination inside source skill directory
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe'], dest: path.join(ROOT, 'skills', 'reframe'), dryRun: true }),
      /overlapping source skill directory/,
    );

    // Reject regular file collision even under --force
    const fileDest = path.join(tmp, 'file-collision');
    fs.mkdirSync(fileDest, { recursive: true });
    const regularFile = path.join(fileDest, 'reframe');
    fs.writeFileSync(regularFile, 'important-user-file', 'utf8');
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe'], dest: fileDest, force: true }),
      /non-directory destination/,
    );
    assert.equal(fs.readFileSync(regularFile, 'utf8'), 'important-user-file');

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

test('writeAllSync handles partial writes until entire buffer is written and throws on zero-byte progress', () => {
  const buf = Buffer.from('hello-agent-armory');
  const chunks = [];
  const fakeFs = {
    writeSync(_fd, b, off, len) {
      const n = Math.min(len, 4);
      chunks.push(b.subarray(off, off + n));
      return n;
    },
  };
  writeAllSync(1, buf, fakeFs);
  assert.equal(Buffer.concat(chunks).toString('utf8'), 'hello-agent-armory');

  assert.throws(
    () => writeAllSync(1, buf, { writeSync: () => 0 }),
    /Short write/,
  );
});

test('installSkills rolls back --force backup on rename failure, surfaces incomplete rollback, and commits zero on staging error', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-rollback-'));
  try {
    const dest = path.join(tmp, 'skills');
    const existingSkill = path.join(dest, 'reframe');
    fs.mkdirSync(existingSkill, { recursive: true });
    fs.writeFileSync(path.join(existingSkill, 'SENTINEL.txt'), 'original-install', 'utf8');

    // Simulate rename failure right after moving existing install to backup
    let renameCalls = 0;
    const failingRenameFs = {
      ...fs,
      renameSync(from, to) {
        renameCalls += 1;
        if (renameCalls === 2) {
          throw new Error('EBUSY: simulated rename failure');
        }
        return fs.renameSync(from, to);
      },
    };
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe'], dest, force: true, fsApi: failingRenameFs }),
      /EBUSY: simulated rename failure/,
    );
    assert.equal(fs.readFileSync(path.join(existingSkill, 'SENTINEL.txt'), 'utf8'), 'original-install');
    const leftoverStages = fs.readdirSync(dest).filter((n) => n.startsWith('.armory-'));
    assert.deepEqual(leftoverStages, []);

    // Surface rollback failure with backup path when both publish and restore fail
    const rbDest = path.join(tmp, 'double-fail');
    const rbExisting = path.join(rbDest, 'reframe');
    fs.mkdirSync(rbExisting, { recursive: true });
    fs.writeFileSync(path.join(rbExisting, 'KEEP.txt'), 'keep', 'utf8');
    let rbRenames = 0;
    const doubleFailFs = {
      ...fs,
      renameSync(from, to) {
        rbRenames += 1;
        if (rbRenames >= 2) throw new Error('EPERM: simulated double rename failure');
        return fs.renameSync(from, to);
      },
    };
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe'], dest: rbDest, force: true, fsApi: doubleFailFs }),
      /rollback incomplete.*armory-backup-reframe/,
    );

    // Simulate mid-staging read failure on second skill -> first skill must NOT be published
    const dest2 = path.join(tmp, 'atomic-multi');
    let readCount = 0;
    const failingStageFs = {
      ...fs,
      readFileSync(p, ...args) {
        readCount += 1;
        if (readCount >= 2) throw new Error('ENOSPC: simulated copy error');
        return fs.readFileSync(p, ...args);
      },
    };
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe', 'dark-cockpit'], dest: dest2, fsApi: failingStageFs }),
      /ENOSPC: simulated copy error/,
    );
    assert.equal(fs.existsSync(path.join(dest2, 'reframe')), false);
    assert.equal(fs.existsSync(path.join(dest2, 'dark-cockpit')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installSkills rejects symlinked ancestors for explicit --dest and skips nested .git directories', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'armory-anc-'));
  try {
    // 1. Symlinked ancestor under explicit --dest (via injected fsApi so it works on all OSes without symlink privileges)
    const linkAncestor = path.join(tmp, 'link-parent');
    const nestedDest = path.join(linkAncestor, 'child-dir');
    const symlinkAncestorFs = {
      ...fs,
      lstatSync(p) {
        if (path.resolve(p) === path.resolve(linkAncestor)) {
          return { isSymbolicLink: () => true, isDirectory: () => false };
        }
        return fs.lstatSync(p);
      },
    };
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe'], dest: nestedDest, dryRun: true, fsApi: symlinkAncestorFs }),
      /Refused to write through symlink/,
    );

    // 2. Canonical overlap check catches symlink alias pointing at source skill directory
    const aliasDest = path.join(tmp, 'alias-dest');
    const aliasFs = {
      ...fs,
      lstatSync(p) {
        if (path.resolve(p) === path.resolve(aliasDest)) return { isSymbolicLink: () => false, isDirectory: () => true };
        return fs.lstatSync(p);
      },
      realpathSync(p) {
        if (path.resolve(p) === path.resolve(aliasDest)) return path.join(ROOT, 'skills', 'reframe');
        return fs.realpathSync(p);
      },
    };
    assert.throws(
      () => installSkills({ rootDir: ROOT, skills: ['reframe'], dest: aliasDest, dryRun: true, fsApi: aliasFs }),
      /overlapping source skill directory/,
    );

    // 3. Nested .git directory inside a skill is skipped by copyDirRecursive (parity with verify.mjs)
    const miniRepo = path.join(tmp, 'mini-repo');
    const skillDir = path.join(miniRepo, 'skills', 'demo-skill');
    fs.mkdirSync(path.join(skillDir, '.git'), { recursive: true });
    fs.mkdirSync(path.join(skillDir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(miniRepo, 'README.md'), '# Demo\n\n- [demo-skill](skills/demo-skill/SKILL.md)\n', 'utf8');
    fs.writeFileSync(
      path.join(skillDir, 'SKILL.md'),
      '---\nname: demo-skill\ndescription: Demo skill for git exclusion test.\n---\n\n# Demo Skill\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(skillDir, 'scripts', 'demo.test.mjs'),
      "import test from 'node:test';\ntest('demo', () => {});\n",
      'utf8',
    );
    fs.writeFileSync(path.join(skillDir, '.git', 'config'), '[core]\n\trepositoryformatversion = 0\n', 'utf8');
    const outDest = path.join(tmp, 'installed-mini');
    installSkills({ rootDir: miniRepo, skills: ['demo-skill'], dest: outDest });
    assert.equal(fs.existsSync(path.join(outDest, 'demo-skill', 'SKILL.md')), true);
    assert.equal(fs.existsSync(path.join(outDest, 'demo-skill', '.git')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
