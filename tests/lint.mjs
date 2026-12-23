// Dependency-free lint gate: syntax-check every shipped/test JS module.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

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
if (failed) process.exit(1);
console.log(`LINT PASS (${files.length} files)`);
