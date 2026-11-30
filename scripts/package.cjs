'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { productName, version, devDependencies } = require('../package.json');

const source = path.resolve(__dirname, '..');
const appName = `${productName} ${version}`;
const archiveName = `${productName}-${version}-Windows-x64.zip`;

function includeFile(file) {
  const relative = file.replace(/\\/g, '/').replace(/^\/+/, '');
  if (/^node_modules\/\./.test(relative)) return false;
  return !relative || relative === 'package.json' || /^(?:assets|renderer|src|node_modules)(?:\/|$)/.test(relative);
}

async function run() {
  if (process.platform !== 'win32') throw new Error('Build the Windows portable release on Windows.');
  const { packager } = await import('@electron/packager');
  const out = path.join(source, 'dist');
  await fs.mkdir(out, { recursive: true });
  const build = await fs.mkdtemp(path.join(out, 'build-'));
  const options = {
    dir: source,
    out: build,
    tmpdir: path.join(build, 'temp'),
    name: productName,
    executableName: appName,
    platform: 'win32',
    arch: 'x64',
    electronVersion: devDependencies.electron,
    asar: false,
    prune: true,
    icon: path.join(source, 'assets/windows-app.ico'),
    appVersion: version,
    win32metadata: { CompanyName: productName, FileDescription: appName, ProductName: productName },
    ignore: file => !includeFile(file),
  };
  if (process.env.MUNIN_ELECTRON_ZIP_DIR) options.electronZipDir = path.resolve(process.env.MUNIN_ELECTRON_ZIP_DIR);
  const [directory] = await packager(options);
  await fs.access(path.join(directory, `${appName}.exe`));
  const archive = path.join(build, archiveName);
  const tar = spawnSync('tar.exe', ['-a', '-c', '-f', archive, '-C', directory, '.'], { stdio: 'inherit' });
  if (tar.error) throw tar.error;
  if (tar.status !== 0) throw new Error('Could not create the ZIP archive.');
  console.log(`Windows application: ${directory}\nWindows ZIP: ${archive}`);
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
