import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const script = join(root, 'prepare-candidate.mjs');
const nativeAssets = {
  appimage: ['Koxora.AppImage', 'Koxora.AppImage.sig'],
  deb: ['Koxora.deb'],
  nsis: ['Koxora.exe', 'Koxora.exe.sig'],
  msi: ['Koxora.msi', 'Koxora.msi.sig'],
  dmg: ['Koxora.dmg'],
  macos: ['Koxora.app.tar.gz', 'Koxora.app.tar.gz.sig'],
};
const expected = [
  ...Object.values(nativeAssets).flat(),
  'apt-repository.tar.gz',
  'latest.json',
  'release-notes.md',
  'studio-web.tar.gz',
].sort();
const commit = 'abcdef1234567890'.repeat(2) + 'abcdef12';

function cli(args, cwd = root, env = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), 'koxora-candidate-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

async function staged(t) {
  const folder = await fixture(t);
  for (const name of expected) await writeFile(join(folder, name), name);
  return folder;
}

function manifest(folder, tag = 'candidate-0.1.0-10-2') {
  return cli(['manifest', folder, '0.1.0', commit, tag, '123']);
}

test('candidate manifest binds the approved version, source, draft and exact bytes', async (t) => {
  const folder = await staged(t);
  const result = manifest(folder);
  assert.equal(result.status, 0, result.stderr);
  const bytes = await readFile(join(folder, 'candidate.json'));
  assert.equal(
    result.stdout.trim(),
    createHash('sha256').update(bytes).digest('hex'),
  );
  const data = JSON.parse(bytes);
  assert.deepEqual(data, {
    schemaVersion: 1,
    version: '0.1.0',
    sourceCommit: commit,
    candidateTag: 'candidate-0.1.0-10-2',
    releaseTag: 'v0.1.0',
    releaseId: 123,
    assets: expected.map((name) => ({
      name,
      sha256: createHash('sha256').update(name).digest('hex'),
      size: name.length,
    })),
  });
  assert.notEqual(manifest(folder).status, 0);
});

test('candidate manifest rejects incorrect tags, unexpected files, symlinks and other payload signatures', async (t) => {
  const folder = await staged(t);
  assert.notEqual(manifest(folder, 'candidate-0.1.1-10-2').status, 0);
  await writeFile(join(folder, 'unexpected'), 'data');
  assert.notEqual(manifest(folder).status, 0);
  await rm(join(folder, 'unexpected'));
  await rm(join(folder, 'Koxora.msi.sig'));
  await writeFile(join(folder, 'other.msi.sig'), 'data');
  assert.notEqual(manifest(folder).status, 0);
  await rm(join(folder, 'other.msi.sig'));
  try {
    await symlink(
      join(folder, 'Koxora.exe.sig'),
      join(folder, 'Koxora.msi.sig'),
    );
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    t.diagnostic(
      'Creating a symlink requires Windows developer mode or elevation',
    );
    return;
  }
  assert.notEqual(manifest(folder).status, 0);
});

test('native collection excludes unrelated files and rejects ambiguous packages', async (t) => {
  const folder = await fixture(t);
  for (const [directory, assets] of Object.entries(nativeAssets)) {
    await mkdir(join(folder, directory));
    for (const name of [...assets, 'ignore.txt'])
      await writeFile(join(folder, directory, name), name);
  }
  const windows = join(folder, 'windows');
  const result = cli(['collect-native', 'windows', folder, windows]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    (await readdir(windows)).sort(),
    [...nativeAssets.nsis, ...nativeAssets.msi].sort(),
  );
  await writeFile(join(folder, 'msi', 'another.msi'), 'data');
  assert.notEqual(
    cli(['collect-native', 'windows', folder, join(folder, 'windows-again')])
      .status,
    0,
  );
});

test('release configuration requires HTTPS and properly configured Windows and macOS signers', async (t) => {
  const folder = await fixture(t);
  const tauri = join(folder, 'apps/studio-desktop/src-tauri');
  await mkdir(tauri, { recursive: true });
  await writeFile(
    join(tauri, 'tauri.conf.json'),
    JSON.stringify({ app: { security: { csp: "connect-src 'self'" } } }),
  );
  const output = join(folder, 'release.json');
  const env = {
    RELEASE_UPDATER_ENDPOINT:
      'https://download.example.invalid/desktop/latest.json',
    RELEASE_UPDATER_PUBLIC_KEY: 'cHVibGljCg==',
  };
  assert.notEqual(
    cli(['desktop-config', 'linux', output], folder, {
      ...env,
      RELEASE_UPDATER_ENDPOINT:
        'http://download.example.invalid/desktop/latest.json',
    }).status,
    0,
  );
  assert.notEqual(
    cli(['desktop-config', 'windows', output], folder, {
      ...env,
      RELEASE_WINDOWS_SIGN_COMMAND: '{"cmd":"sign.exe","args":[]}',
    }).status,
    0,
  );
  assert.notEqual(
    cli(['desktop-config', 'macos', output], folder, {
      ...env,
      RELEASE_APPLE_SIGNING_IDENTITY: '-',
    }).status,
    0,
  );
  const success = cli(['desktop-config', 'windows', output], folder, {
    ...env,
    RELEASE_WINDOWS_SIGN_COMMAND: '{"cmd":"sign.exe","args":["%1"]}',
  });
  assert.equal(success.status, 0, success.stderr);
  const config = JSON.parse(await readFile(output, 'utf8'));
  assert.deepEqual(config.plugins.updater.endpoints, [
    env.RELEASE_UPDATER_ENDPOINT,
  ]);
  assert.equal(config.plugins.updater.requireSignedVersion, true);
  assert.match(config.app.security.csp, /https:\/\/download\.example\.invalid/);
  assert.deepEqual(config.bundle.windows.signCommand, {
    cmd: 'sign.exe',
    args: ['%1'],
  });
});

test('release version agrees with the checked-out project and MSI limits', async () => {
  const project = join(root, '..', '..');
  const { version } = JSON.parse(
    await readFile(join(project, 'package.json'), 'utf8'),
  );
  const result = cli(['verify-version', version], project);
  assert.equal(result.status, 0, result.stderr);
  assert.notEqual(cli(['verify-version', '1.2.3-beta'], project).status, 0);
  assert.notEqual(cli(['verify-version', '0.1.65536'], project).status, 0);
  const different = version === '1.2.3' ? '1.2.4' : '1.2.3';
  assert.notEqual(cli(['verify-version', different], project).status, 0);
});
