#!/usr/bin/env node
// install.mjs — Zero-dependency, verify-first cross-platform skill installer for agent-armory.
// Works identically on macOS, Linux, and Windows PowerShell (Node 20+ built-ins only).
//
// Usage:
//   node scripts/install.mjs --list
//   node scripts/install.mjs --skill x-brief [--target agents|claude|codex|project] [--dry-run] [--force]
//   node scripts/install.mjs --all --dest /path/to/skills [--dry-run] [--force]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listSkills, verifyRepo } from './verify.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VALID_SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function resolveTargetDir(target, { homeDir = os.homedir(), cwd = process.cwd(), dest = null } = {}) {
  if (dest) return path.resolve(dest);
  switch (target || 'agents') {
    case 'agents':
      return path.join(homeDir, '.agents', 'skills');
    case 'claude':
      return path.join(homeDir, '.claude', 'skills');
    case 'codex':
      return path.join(homeDir, '.codex', 'skills');
    case 'project':
      return path.join(cwd, '.agents', 'skills');
    default:
      throw new Error(`Unknown --target "${target}" (expected: agents, claude, codex, project)`);
  }
}

function assertNotSymlink(targetPath, fsApi = fs) {
  try {
    const st = fsApi.lstatSync(targetPath);
    if (st.isSymbolicLink()) {
      throw new Error(`Refused to write through symlink: ${targetPath}`);
    }
    return st;
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    return null;
  }
}

function assertNoSymlinkBelow(baseDir, targetPath, fsApi = fs) {
  const base = path.resolve(baseDir);
  let cur = path.resolve(targetPath);
  while (cur !== base) {
    assertNotSymlink(cur, fsApi);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
}

function resolveCanonicalPath(targetPath, fsApi = fs) {
  let cur = path.resolve(targetPath);
  const tail = [];
  while (true) {
    try {
      const real = fsApi.realpathSync(cur);
      return tail.length > 0 ? path.join(real, ...tail.reverse()) : real;
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
      const parent = path.dirname(cur);
      if (parent === cur) return path.resolve(targetPath);
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

function assertExplicitDestAncestorsSafe(dest, destRoot, { homeDir, cwd, fsApi = fs }) {
  assertNotSymlink(destRoot, fsApi);
  const resolvedDest = path.resolve(destRoot);
  const bases = [];
  if (!path.isAbsolute(dest)) bases.push(path.resolve(cwd));
  for (const candidate of [cwd, homeDir, os.tmpdir()]) {
    if (!candidate) continue;
    const resolvedBase = path.resolve(candidate);
    if (isInsideDir(resolvedBase, resolvedDest)) bases.push(resolvedBase);
    try {
      const realBase = fsApi.realpathSync(resolvedBase);
      if (realBase !== resolvedBase && isInsideDir(realBase, resolvedDest)) bases.push(realBase);
    } catch {
      // ignore non-existent virtual test bases
    }
  }
  if (bases.length > 0) {
    // Check from the deepest matching known root down to destRoot (avoids false positives on macOS /var -> /private/var).
    bases.sort((a, b) => b.length - a.length);
    assertNoSymlinkBelow(bases[0], resolvedDest, fsApi);
    return;
  }
  const fsRoot = path.parse(resolvedDest).root;
  const darwinSystemLinks = process.platform === 'darwin' ? new Set(['/var', '/tmp', '/etc']) : null;
  let cur = resolvedDest;
  while (cur !== fsRoot) {
    if (!darwinSystemLinks || !darwinSystemLinks.has(cur)) {
      assertNotSymlink(cur, fsApi);
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
}

function isInsideDir(rootDir, candidate) {
  const rel = path.relative(path.resolve(rootDir), path.resolve(candidate));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function pathsOverlap(a, b) {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  const normA = process.platform === 'win32' ? ra.toLowerCase() : ra;
  const normB = process.platform === 'win32' ? rb.toLowerCase() : rb;
  if (normA === normB) return true;
  return isInsideDir(normA, normB) || isInsideDir(normB, normA);
}

export function writeAllSync(fd, buffer, fsApi = fs) {
  let offset = 0;
  while (offset < buffer.length) {
    const written = fsApi.writeSync(fd, buffer, offset, buffer.length - offset, offset);
    if (written <= 0) {
      throw new Error(`Short write: wrote ${offset} of ${buffer.length} bytes`);
    }
    offset += written;
  }
}

function copyFileNoFollow(src, dst, fsApi = fs) {
  assertNotSymlink(dst, fsApi);
  const data = fsApi.readFileSync(src);
  const flags = fsApi.constants.O_WRONLY | fsApi.constants.O_CREAT | fsApi.constants.O_EXCL | (fsApi.constants.O_NOFOLLOW || 0);
  const fd = fsApi.openSync(dst, flags, 0o644);
  try {
    writeAllSync(fd, data, fsApi);
  } finally {
    fsApi.closeSync(fd);
  }
}

function copyDirRecursive(srcDir, dstDir, fsApi = fs) {
  assertNotSymlink(dstDir, fsApi);
  fsApi.mkdirSync(dstDir, { recursive: true });
  let filesCopied = 0;
  for (const entry of fsApi.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Refused to copy symlink source: ${src}`);
    }
    if (entry.isDirectory()) {
      assertNotSymlink(dst, fsApi);
      filesCopied += copyDirRecursive(src, dst, fsApi);
    } else if (entry.isFile()) {
      copyFileNoFollow(src, dst, fsApi);
      filesCopied += 1;
    }
  }
  return filesCopied;
}

export function installSkills({
  rootDir = ROOT,
  skills = [],
  all = false,
  target = 'agents',
  dest = null,
  dryRun = false,
  force = false,
  homeDir = os.homedir(),
  cwd = process.cwd(),
  fsApi = fs,
} = {}) {
  const report = verifyRepo(rootDir);
  if (report.errors.length > 0) {
    throw new Error(`Repository verification failed:\n${report.errors.join('\n')}`);
  }

  if (all && skills.length > 0) {
    throw new Error('Cannot combine --all with --skill <name>.');
  }

  const catalog = listSkills(rootDir);
  const byName = new Map(catalog.map((s) => [s.name, s]));
  const requested = all ? catalog.map((s) => s.name) : [...new Set(skills)];
  if (requested.length === 0) {
    throw new Error('Specify at least one --skill <name> or pass --all (use --list to inspect skills).');
  }

  for (const name of requested) {
    if (!VALID_SKILL_NAME_RE.test(name) || !byName.has(name)) {
      throw new Error(`Unknown or invalid skill "${name}". Available: ${catalog.map((s) => s.name).join(', ')}`);
    }
  }

  const destRoot = resolveTargetDir(target, { homeDir, cwd, dest });
  if (dest) {
    assertExplicitDestAncestorsSafe(dest, destRoot, { homeDir, cwd, fsApi });
  } else {
    const baseDir = target === 'project' ? cwd : homeDir;
    assertNoSymlinkBelow(baseDir, destRoot, fsApi);
  }
  const realDestRoot = resolveCanonicalPath(destRoot, fsApi);

  // Pre-flight validate every target (containment, lexical + canonical overlap, symlink, existence) before writing anything.
  const plan = [];
  for (const name of requested) {
    const srcDir = byName.get(name).dir;
    const dstDir = path.join(destRoot, name);
    if (!isInsideDir(destRoot, dstDir)) {
      throw new Error(`Refused destination escaping target directory: ${dstDir}`);
    }
    const realSrcDir = resolveCanonicalPath(srcDir, fsApi);
    const realDstDir = path.join(realDestRoot, name);
    const normSrc = process.platform === 'win32' ? path.resolve(srcDir).toLowerCase() : path.resolve(srcDir);
    const normDestRoot = process.platform === 'win32' ? path.resolve(destRoot).toLowerCase() : path.resolve(destRoot);
    const normRealSrc = process.platform === 'win32' ? realSrcDir.toLowerCase() : realSrcDir;
    const normRealDestRoot = process.platform === 'win32' ? realDestRoot.toLowerCase() : realDestRoot;
    if (
      normDestRoot === normSrc
      || isInsideDir(normSrc, normDestRoot)
      || pathsOverlap(srcDir, dstDir)
      || normRealDestRoot === normRealSrc
      || isInsideDir(normRealSrc, normRealDestRoot)
      || pathsOverlap(realSrcDir, realDstDir)
    ) {
      throw new Error(`Refused destination overlapping source skill directory: ${dstDir}`);
    }
    const existingStat = assertNotSymlink(dstDir, fsApi);
    const exists = existingStat !== null;
    if (exists && !existingStat.isDirectory()) {
      throw new Error(`Refused to overwrite non-directory destination: ${dstDir}`);
    }
    if (exists && !force && !dryRun) {
      throw new Error(`Destination already exists: ${dstDir} (re-run with --force to overwrite)`);
    }
    plan.push({ name, srcDir, dstDir, exists });
  }

  const installed = [];
  if (dryRun) {
    for (const step of plan) {
      installed.push({ name: step.name, destination: step.dstDir, files: 0, dryRun: true, wouldOverwrite: step.exists });
    }
    return { destRoot, installed };
  }

  fsApi.mkdirSync(destRoot, { recursive: true });

  // Phase 1: stage ALL requested skills first; if any copy fails, clean up all staging dirs with zero commits.
  const staged = [];
  try {
    for (const step of plan) {
      const stageDir = fsApi.mkdtempSync(path.join(destRoot, `.armory-stage-${step.name}-`));
      staged.push({ ...step, stageDir, files: 0, backupDir: null, committed: false });
      staged[staged.length - 1].files = copyDirRecursive(step.srcDir, stageDir, fsApi);
    }
  } catch (err) {
    for (const s of staged) {
      fsApi.rmSync(s.stageDir, { recursive: true, force: true });
    }
    throw err;
  }

  // Phase 2: publish all staged skills atomically with recoverable backups; roll back everything on failure.
  try {
    for (const s of staged) {
      if (s.exists && force) {
        assertNotSymlink(s.dstDir, fsApi);
        const backupDir = path.join(destRoot, `.armory-backup-${s.name}-${process.pid}-${Date.now()}`);
        fsApi.renameSync(s.dstDir, backupDir);
        s.backupDir = backupDir;
      }
      fsApi.renameSync(s.stageDir, s.dstDir);
      s.committed = true;
    }
  } catch (err) {
    // Roll back in reverse order so prior installations are restored intact; surface any rollback failure.
    const rollbackFailures = [];
    for (let i = staged.length - 1; i >= 0; i--) {
      const s = staged[i];
      if (s.committed) {
        try {
          fsApi.rmSync(s.dstDir, { recursive: true, force: true });
        } catch (rbErr) {
          rollbackFailures.push(`remove ${s.dstDir}: ${rbErr?.message || rbErr}`);
        }
      }
      if (s.backupDir) {
        try {
          fsApi.renameSync(s.backupDir, s.dstDir);
        } catch (rbErr) {
          rollbackFailures.push(`restore ${s.backupDir} -> ${s.dstDir}: ${rbErr?.message || rbErr}`);
        }
      }
      try {
        fsApi.rmSync(s.stageDir, { recursive: true, force: true });
      } catch (rbErr) {
        rollbackFailures.push(`cleanup ${s.stageDir}: ${rbErr?.message || rbErr}`);
      }
    }
    if (rollbackFailures.length > 0) {
      throw new Error(
        `${err?.message || err} (rollback incomplete; retained backups/errors: ${rollbackFailures.join('; ')})`,
      );
    }
    throw err;
  }

  // Phase 3: all replacements committed — remove backups.
  for (const s of staged) {
    if (s.backupDir) {
      fsApi.rmSync(s.backupDir, { recursive: true, force: true });
    }
    installed.push({ name: s.name, destination: s.dstDir, files: s.files, dryRun: false, overwritten: s.exists });
  }

  return { destRoot, installed };
}

function parseArgs(argv) {
  const opts = { list: false, all: false, skills: [], target: 'agents', dest: null, dryRun: false, force: false, json: false };
  const take = (flag, idx) => {
    const val = argv[idx];
    if (!val || val.startsWith('--')) throw new Error(`Missing value for ${flag}`);
    return val;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list') opts.list = true;
    else if (a === '--all') opts.all = true;
    else if (a === '--skill') opts.skills.push(take(a, ++i));
    else if (a === '--target') opts.target = take(a, ++i);
    else if (a === '--dest') opts.dest = take(a, ++i);
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') {
      console.log(
        'Usage: node scripts/install.mjs --list | (--skill <name>... | --all) ' +
        '[--target agents|claude|codex|project] [--dest <dir>] [--dry-run] [--force] [--json]',
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.list) {
      const skills = listSkills(ROOT);
      if (opts.json) {
        console.log(JSON.stringify({ skills: skills.map(({ name, description }) => ({ name, description })) }, null, 2));
      } else {
        for (const s of skills) console.log(`${s.name}\t${s.description}`);
      }
      process.exit(0);
    }
    const result = installSkills({
      rootDir: ROOT,
      skills: opts.skills,
      all: opts.all,
      target: opts.target,
      dest: opts.dest,
      dryRun: opts.dryRun,
      force: opts.force,
    });
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      for (const item of result.installed) {
        const prefix = item.dryRun ? 'dry-run' : 'installed';
        console.log(`${prefix}  ${item.name} -> ${item.destination}${item.dryRun ? '' : ` (${item.files} files)`}`);
      }
    }
  } catch (err) {
    console.error(`ERROR  ${err?.message || String(err)}`);
    process.exit(2);
  }
}
