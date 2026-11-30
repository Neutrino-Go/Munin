'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const electron = require('electron');

const root = path.resolve(__dirname, '..');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !key.startsWith('ZHIFU_BETA_') && key !== 'ELECTRON_RUN_AS_NODE'));
Object.assign(env, {
  ZHIFU_BETA_QA: '1',
  ZHIFU_BETA_PROFILE: path.join(root, '.local', 'dev-profile'),
});

const child = spawn(electron, [root, ...process.argv.slice(2)], { cwd: root, env, stdio: 'inherit' });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
