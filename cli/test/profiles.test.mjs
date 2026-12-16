import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { PROFILES } from '../profiles.mjs';
import { CLAUDE_ONLY_RULES, isGenerated, parsePaths, splitFrontmatter } from '../render.mjs';

// Every profile is checked here, so a new agent only needs its own profile to be covered.
const CLI = resolve(fileURLToPath(import.meta.url), '..', '..', 'agentgov.mjs');
const STACK = 'java-react';

for (const [id, profile] of Object.entries(PROFILES)) {
  test(`${id}: the profile is complete`, () => {
    assert.equal(typeof profile.description, 'string');
    if (profile.rules) {
      const { dir, extension, frontmatter, variants } = profile.rules;
      assert.equal(typeof dir, 'string');
      assert.match(extension, /^\.[\w.]+$/);
      for (const paths of [[], ['backend/src/**/*.java', 'infra/**/*']]) {
        const all = variants ? variants(paths) : [{ suffix: '', frontmatter: frontmatter(paths) }];
        assert.ok(all.length >= 1, `${id} variants`);
        for (const variant of all) {
          assert.equal(typeof variant.suffix, 'string');
          const lines = variant.frontmatter;
          assert.ok(lines === null || (typeof lines === 'string' && !lines.includes('---')), `${id} frontmatter`);
        }
      }
    }
    if (profile.file) {
      assert.equal(typeof profile.file.path, 'string');
      assert.equal(typeof profile.file.render, 'function');
    }
  });

  if (!profile.rules) continue;

  test(`${id}: init and update render the expected generated files per rule`, () => {
    const project = mkdtempSync(join(tmpdir(), `agentgov-${id}-`));
    try {
      execFileSync(process.execPath, [CLI, 'init', project, '--stack', STACK, '--tools', id], { stdio: 'pipe' });
      const { dir, extension, frontmatter, variants } = profile.rules;
      const rules = readdirSync(join(project, '.claude', 'rules')).filter((name) => !CLAUDE_ONLY_RULES.includes(name));
      const expected = [];
      for (const rule of rules) {
        const [source] = splitFrontmatter(readFileSync(join(project, '.claude', 'rules', rule), 'utf8'));
        const paths = source ? parsePaths(source) : [];
        const all = variants ? variants(paths) : [{ suffix: '', frontmatter: frontmatter(paths) }];
        for (const variant of all) {
          const outName = rule.replace(/\.md$/, `${variant.suffix}${extension}`);
          expected.push(outName);
          const text = readFileSync(join(project, dir, outName), 'utf8');
          const lines = variant.frontmatter;
          assert.equal(splitFrontmatter(text)[0], lines === null ? '' : `---\n${lines}\n---\n`, `${outName} frontmatter`);
          assert.ok(isGenerated(text), `${outName} carries the generated marker`);
        }
      }
      assert.deepEqual(readdirSync(join(project, dir)).sort(), expected.sort());

      rmSync(join(project, '.claude', 'rules', 'testing.md'));
      execFileSync(process.execPath, [CLI, 'update', project], { stdio: 'pipe' });
      assert.ok(!readdirSync(join(project, dir)).some((name) => name.startsWith('testing')), 'files of a deleted rule are removed');
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
}

test('windsurf: one file per glob, always-on guard, stale variants removed', () => {
  const project = mkdtempSync(join(tmpdir(), 'agentgov-windsurf-variants-'));
  try {
    execFileSync(process.execPath, [CLI, 'init', project, '--stack', STACK, '--tools', 'windsurf'], { stdio: 'pipe' });
    const rulesDir = join(project, '.claude', 'rules');
    const outDir = join(project, '.windsurf', 'rules');
    writeFileSync(join(rulesDir, 'multi.md'), '---\npaths:\n  - "src/**/*.ts"\n  - "test/**/*.ts"\n---\nMulti rule.\n');
    writeFileSync(join(rulesDir, 'everywhere.md'), '---\npaths:\n  - "**/*"\n  - "src/**/*.ts"\n---\nEverywhere rule.\n');
    execFileSync(process.execPath, [CLI, 'update', project], { stdio: 'pipe' });
    assert.match(readFileSync(join(outDir, 'multi-1.md'), 'utf8'), /trigger: glob\nglobs: "src\/\*\*\/\*\.ts"/);
    assert.match(readFileSync(join(outDir, 'multi-2.md'), 'utf8'), /trigger: glob\nglobs: "test\/\*\*\/\*\.ts"/);
    assert.ok(!existsSync(join(outDir, 'multi.md')));
    assert.match(readFileSync(join(outDir, 'everywhere.md'), 'utf8'), /trigger: always_on/);
    // Shrinking the glob list removes stale variant files.
    writeFileSync(join(rulesDir, 'multi.md'), '---\npaths:\n  - "src/**/*.ts"\n---\nMulti rule.\n');
    execFileSync(process.execPath, [CLI, 'update', project], { stdio: 'pipe' });
    assert.ok(existsSync(join(outDir, 'multi.md')));
    assert.ok(!existsSync(join(outDir, 'multi-1.md')) && !existsSync(join(outDir, 'multi-2.md')));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('windsurf: a project rule named like a numbered variant keeps its own file', () => {
  const project = mkdtempSync(join(tmpdir(), 'agentgov-windsurf-collision-'));
  try {
    execFileSync(process.execPath, [CLI, 'init', project, '--stack', STACK, '--tools', 'windsurf'], { stdio: 'pipe' });
    const rulesDir = join(project, '.claude', 'rules');
    const outDir = join(project, '.windsurf', 'rules');
    writeFileSync(join(rulesDir, 'multi.md'), '---\npaths:\n  - "src/**/*.ts"\n  - "test/**/*.ts"\n---\nMulti rule.\n');
    writeFileSync(join(rulesDir, 'multi-1.md'), '---\npaths:\n  - "docs/**/*.md"\n---\nOwn rule.\n');
    execFileSync(process.execPath, [CLI, 'update', project], { stdio: 'pipe' });
    assert.match(readFileSync(join(outDir, 'multi-1.md'), 'utf8'), /globs: "docs\/[^]*Own rule\./);
    assert.match(readFileSync(join(outDir, 'multi-1_.md'), 'utf8'), /globs: "src\/[^]*Multi rule\./);
    assert.match(readFileSync(join(outDir, 'multi-2.md'), 'utf8'), /globs: "test\/[^]*Multi rule\./);
    assert.equal(execFileSync(process.execPath, [CLI, 'update', project], { encoding: 'utf8' }).trim(), 'already up to date');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
