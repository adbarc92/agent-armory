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

function assertNotSymlink(targetPath) {
  try {
    const st = fs.lstatSync(targetPath);
    if (st.isSymbolicLink()) {
      throw new Error(`Refused to write through symlink: ${targetPath}`);
    }
    return st;
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    return null;
  }
}

function assertNoSymlinkBelow(baseDir, targetPath) {
  const base = path.resolve(baseDir);
  let cur = path.resolve(targetPath);
  while (cur !== base) {
    assertNotSymlink(cur);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
}

function isInsideDir(rootDir, candidate) {
  const rel = path.relative(path.resolve(rootDir), path.resolve(candidate));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function copyFileNoFollow(src, dst) {
  assertNotSymlink(dst);
  const data = fs.readFileSync(src);
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(dst, flags, 0o644);
  try {
    fs.writeSync(fd, data, 0, data.length, 0);
  } finally {
    fs.closeSync(fd);
  }
}

function copyDirRecursive(srcDir, dstDir) {
  assertNotSymlink(dstDir);
  fs.mkdirSync(dstDir, { recursive: true });
  let filesCopied = 0;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Refused to copy symlink source: ${src}`);
    }
    if (entry.isDirectory()) {
      assertNotSymlink(dst);
      filesCopied += copyDirRecursive(src, dst);
    } else if (entry.isFile()) {
      copyFileNoFollow(src, dst);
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
    assertNotSymlink(destRoot);
  } else {
    const baseDir = target === 'project' ? cwd : homeDir;
    assertNoSymlinkBelow(baseDir, destRoot);
  }

  // Pre-flight validate every target before writing any file to disk.
  const plan = [];
  for (const name of requested) {
    const srcDir = byName.get(name).dir;
    const dstDir = path.join(destRoot, name);
    if (!isInsideDir(destRoot, dstDir)) {
      throw new Error(`Refused destination escaping target directory: ${dstDir}`);
    }
    const existingStat = assertNotSymlink(dstDir);
    const exists = existingStat !== null;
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

  fs.mkdirSync(destRoot, { recursive: true });
  for (const step of plan) {
    const stageDir = fs.mkdtempSync(path.join(destRoot, `.armory-stage-${step.name}-`));
    try {
      const files = copyDirRecursive(step.srcDir, stageDir);
      if (step.exists && force) {
        assertNotSymlink(step.dstDir);
        fs.rmSync(step.dstDir, { recursive: true, force: true });
      }
      fs.renameSync(stageDir, step.dstDir);
      installed.push({ name: step.name, destination: step.dstDir, files, dryRun: false, overwritten: step.exists });
    } catch (err) {
      fs.rmSync(stageDir, { recursive: true, force: true });
      throw err;
    }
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
