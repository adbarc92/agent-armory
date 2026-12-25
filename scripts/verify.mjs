#!/usr/bin/env node
// verify.mjs — Zero-dependency offline verification for agent-armory.
// Validates every skill's YAML frontmatter, checks relative Markdown links, enforces zero-dependency
// & offline script hygiene (no package.json/node_modules/private paths/network imports), and runs every *.test.mjs test file.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PRIVATE_LEAK_RE = /(?:E:\\MajorProjects|C:\\Users\\|docs-hub|llm-suite\.local|127\.0\.0\.1:8787|adbarc92\/nexus)/i;
const FORBIDDEN_NET_MODULES = new Set([
  'http', 'https', 'net', 'tls', 'dgram', 'dns', 'dns/promises', 'http2',
  'node:http', 'node:https', 'node:net', 'node:tls', 'node:dgram', 'node:dns', 'node:dns/promises', 'node:http2',
]);
const FORBIDDEN_DEP_NAMES = new Set(['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'node_modules']);
const INSTALL_CMD_RE = /\b(?:npm\s+(?:install|i|ci|add)\b|npx\s+|pnpm\s+(?:add|install|dlx)\b|yarn\s+(?:add|install)\b|pip3?\s+install\b|curl\s+|wget\s+)/i;
const EXEC_INSTALL_RE = /\b(?:execFile|spawn)(?:Sync)?\s*\(\s*['"](?:npm|npx|pnpm|yarn|pip|pip3|curl|wget)['"]/i;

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

function walkFiles(dir, out = [], depViolations = [], rootDir = dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (FORBIDDEN_DEP_NAMES.has(entry.name)) {
      depViolations.push(`Forbidden dependency artifact present: ${rel}`);
      if (entry.isDirectory()) continue;
    }
    if (entry.isDirectory()) walkFiles(full, out, depViolations, rootDir);
    else out.push(full);
  }
  return out;
}

function stripJsComments(code) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < code.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < code.length && code[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function lintSkillScript(rel, source, errors) {
  const clean = stripJsComments(source);
  const importRe = /(?:(?:import|export)\s*(?:[^'"`;]*?\bfrom\s*)?|import\s*\(\s*|require\s*\(\s*)['"`]([^'"`${}]+)['"`]/g;
  let m;
  while ((m = importRe.exec(clean)) !== null) {
    const spec = m[1].trim();
    if (FORBIDDEN_NET_MODULES.has(spec)) {
      errors.push(`${rel}: forbidden network module import "${spec}"`);
      continue;
    }
    if (!spec.startsWith('node:') && !spec.startsWith('./') && !spec.startsWith('../')) {
      errors.push(`${rel}: non-node bare external import "${spec}"`);
    }
  }
  if (/\bfetch\s*\(/.test(clean)) {
    errors.push(`${rel}: forbidden global fetch() call in offline skill script`);
  }
  if (INSTALL_CMD_RE.test(clean) || EXEC_INSTALL_RE.test(clean)) {
    errors.push(`${rel}: forbidden package manager or network installer command in offline skill script`);
  }
}

export function verifyRepo(rootDir = ROOT) {
  const errors = [];
  const skillsDir = path.join(rootDir, 'skills');

  // 1. Recursive zero-dependency check + file collection
  const depViolations = [];
  const allFiles = walkFiles(rootDir, [], depViolations, rootDir);
  errors.push(...depViolations);

  // 2. Skill frontmatter validation
  const skillDirs = fs.existsSync(skillsDir)
    ? fs.readdirSync(skillsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
    : [];

  if (skillDirs.length === 0) errors.push('No skills found under skills/');

  for (const name of skillDirs) {
    const skillFile = path.join(skillsDir, name, 'SKILL.md');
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

  // 3. Relative Markdown links + private-leak hygiene + offline script lint + collect tests
  const testFiles = [];
  const skillTestFiles = [];

  for (const file of allFiles) {
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    if (rel.endsWith('.test.mjs')) {
      testFiles.push(file);
      if (rel.startsWith('skills/')) skillTestFiles.push(file);
    }
    if (rel === 'scripts/verify.mjs') continue;
    const text = fs.readFileSync(file, 'utf8');
    if (PRIVATE_LEAK_RE.test(text)) {
      errors.push(`${rel}: contains private/local environment reference`);
    }
    if (/^skills\/[^/]+\/scripts\/.*\.(?:mjs|js|cjs)$/.test(rel)) {
      lintSkillScript(rel, text, errors);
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

  if (skillTestFiles.length === 0) {
    errors.push('No skill *.test.mjs unit test files found under skills/');
  }

  return { errors, skillDirs, testFiles, skillTestFiles };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const { errors, skillDirs, testFiles } = verifyRepo(ROOT);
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
}
