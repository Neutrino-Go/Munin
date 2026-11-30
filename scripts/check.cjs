'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'assets' ? [] : sourceFiles(file);
    return /\.(?:c?js)$/.test(file) ? [file] : [];
  });
}

const files = ['src', 'renderer', 'scripts', 'tests'].flatMap(name => sourceFiles(path.join(root, name)));
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
for (const relative of ['renderer/index.html', 'renderer/assets/brand.png', 'renderer/assets/icons.json', 'assets/windows-app.ico']) {
  assert.ok(fs.statSync(path.join(root, relative)).size > 0, relative);
}
console.log(`Syntax checked ${files.length} files.`);
