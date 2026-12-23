// Dependency-free lint gate: syntax-check every shipped/test JS module.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const roots = ['tgcloud', 'tests'];
const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(?:js|mjs)$/.test(name)) files.push(path);
  }
}
for (const root of roots) walk(root);
let failed = false;
for (const file of files.sort()) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed = true;
    console.error(`LINT FAIL ${file}\n${result.stderr || result.stdout}`);
  }
}
try {
  const html = readFileSync('dist/index.html', 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  if (!scripts.length) throw new Error('no inline script');
  const tmp = join(mkdtempSync(join(tmpdir(),'probot-lint-')), 'miniapp.js');
  writeFileSync(tmp, scripts.join('\n'));
  const r = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8' });
  if (r.status !== 0) { failed = true; console.error(`LINT FAIL dist/index.html inline script\n${r.stderr||r.stdout}`); }
  else files.push('dist/index.html#inline');
} catch (e) { failed = true; console.error(`LINT FAIL dist/index.html ${e.message}`); }
if (failed) process.exit(1);
console.log(`LINT PASS (${files.length} files)`);
