#!/usr/bin/env node
// verify.mjs — Zero-dependency offline verification for agent-armory.
// Validates every skill's YAML frontmatter, checks relative Markdown links, enforces zero-dependency
// hygiene (no package.json/node_modules/private paths), and runs every *.test.mjs test file.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_DIR = path.join(ROOT, 'skills');

const PRIVATE_LEAK_RE = /(?:E:\\MajorProjects|C:\\Users\\|docs-hub|llm-suite\.local|127\.0\.0\.1:8787|adbarc92\/nexus)/i;

function parseFrontmatter(md) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (kv) fm[kv[1]] = kv[2].trim().replace(/^(['"])([\s\S]*)\1$/, '$2');
  }
  return fm;
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

const errors = [];

// 1. Zero-dependency check
for (const forbidden of ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'node_modules']) {
  if (fs.existsSync(path.join(ROOT, forbidden))) {
    errors.push(`Forbidden dependency artifact present: ${forbidden}`);
  }
}

// 2. Skill frontmatter validation
const skillDirs = fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

if (skillDirs.length === 0) errors.push('No skills found under skills/');

for (const name of skillDirs) {
  const skillFile = path.join(SKILLS_DIR, name, 'SKILL.md');
  if (!fs.existsSync(skillFile)) {
    errors.push(`skills/${name}: missing SKILL.md`);
    continue;
  }
  const md = fs.readFileSync(skillFile, 'utf8');
  const fm = parseFrontmatter(md);
  if (!fm) {
    errors.push(`skills/${name}/SKILL.md: missing YAML frontmatter`);
    continue;
  }
  if (fm.name !== name) errors.push(`skills/${name}/SKILL.md: frontmatter name "${fm.name}" does not match directory "${name}"`);
  if (!fm.description || fm.description.length > 450) {
    errors.push(`skills/${name}/SKILL.md: description missing or >450 chars`);
  }
  if ('disable-model-invocation' in fm && !/^(true|false)$/.test(fm['disable-model-invocation'])) {
    errors.push(`skills/${name}/SKILL.md: invalid disable-model-invocation "${fm['disable-model-invocation']}"`);
  }
}

// 3. Relative Markdown links + private-leak hygiene + collect tests
const allFiles = walkFiles(ROOT);
const testFiles = [];

for (const file of allFiles) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel.endsWith('.test.mjs')) testFiles.push(file);
  if (rel === 'scripts/verify.mjs') continue;
  const text = fs.readFileSync(file, 'utf8');
  if (PRIVATE_LEAK_RE.test(text)) {
    errors.push(`${rel}: contains private/local environment reference`);
  }
  if (file.endsWith('.md')) {
    const stripped = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]+`/g, '');
    const linkRe = /\[[^\]]+\]\(([^)]+)\)/g;
    let m;
    while ((m = linkRe.exec(stripped)) !== null) {
      const target = m[1].trim().split('#')[0];
      if (!target || /^(https?:|mailto:|#|<)/i.test(target)) continue;
      const resolved = path.resolve(path.dirname(file), target);
      if (!fs.existsSync(resolved)) {
        errors.push(`${rel}: broken relative link "${m[1]}"`);
      }
    }
  }
}

if (errors.length > 0) {
  for (const e of errors) console.error(`FAIL  ${e}`);
  process.exit(1);
}

console.log(`ok  verified ${skillDirs.length} skills (${skillDirs.join(', ')}), 0 broken links, 0 dependency files`);

// 4. Run every *.test.mjs
if (testFiles.length === 0) {
  console.error('FAIL  no *.test.mjs unit test files found');
  process.exit(1);
}
execFileSync(process.execPath, ['--test', ...testFiles], { cwd: ROOT, stdio: 'inherit' });
