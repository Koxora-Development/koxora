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
const publishedData = [
  'Koxora_0.1.0_x86_64.flatpak',
  'Koxora_0.1.0_x86_64.flatpak.gpg',
  'Koxora_0.1.0_x86_64.flatpak.asc',
  'apt-repository.tar.gz',
  'latest.json',
  'release-notes.md',
  'studio-web.tar.gz',
];
const expected = [
  ...Object.values(nativeAssets).flat(),
  ...publishedData,
].sort();
const commit = 'abcdef1234567890'.repeat(2) + 'abcdef12';
const signingSettings = {
  RELEASE_UPDATER_ENDPOINT:
    'https://download.example.invalid/desktop/latest.json',
  RELEASE_UPDATER_PUBLIC_KEY: 'cHVibGljCg==',
  RELEASE_WINDOWS_SIGN_COMMAND: '{"cmd":"sign.exe","args":["%1"]}',
  RELEASE_APPLE_SIGNING_IDENTITY: 'Developer ID Application: Example (TEST)',
  APPLE_API_KEY: 'test-key-id',
  APPLE_API_ISSUER: 'test-key-issuer',
  RELEASE_APT_GPG_FINGERPRINT: 'a'.repeat(40),
  RELEASE_FLATPAK_GPG_FINGERPRINT: 'b'.repeat(40),
  HAS_RELEASE_FLATPAK_GPG_PRIVATE_KEY_BASE64: 'true',
  HAS_TAURI_SIGNING_PRIVATE_KEY: 'true',
  HAS_APPLE_CERTIFICATE: 'true',
  HAS_APPLE_CERTIFICATE_PASSWORD: 'true',
  HAS_APPLE_API_KEY_CONTENT: 'true',
  HAS_RELEASE_APT_GPG_PRIVATE_KEY_BASE64: 'true',
};

function cli(args, cwd = root, env = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env },
  });
}

async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), 'koxora-candidate-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

async function staged(t, names = expected) {
  const folder = await fixture(t);
  for (const name of names) await writeFile(join(folder, name), name);
  return folder;
}

function manifest(folder, tag = 'candidate-0.1.0-10-2', ...profile) {
  return cli(
    ['manifest', folder, '0.1.0', commit, tag, '123', ...profile],
    root,
    { RELEASE_FLATPAK_GPG_FINGERPRINT: 'b'.repeat(40) },
  );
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
    schemaVersion: 2,
    flatpakFingerprint: 'B'.repeat(40),
    profile: 'full',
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

test('Linux candidate requires AppImage, DEB and signed Flatpak alongside the web and update data', async (t) => {
  const names = [
    ...nativeAssets.appimage,
    ...nativeAssets.deb,
    ...publishedData,
  ].sort();
  const folder = await staged(t, names);
  assert.notEqual(manifest(folder).status, 0);
  assert.notEqual(manifest(folder, undefined, 'other').status, 0);
  await writeFile(join(folder, 'Koxora.exe'), 'unexpected package');
  assert.notEqual(manifest(folder, undefined, 'linux').status, 0);
  await rm(join(folder, 'Koxora.exe'));
  await rm(join(folder, 'Koxora.AppImage.sig'));
  assert.notEqual(manifest(folder, undefined, 'linux').status, 0);
  await writeFile(join(folder, 'Koxora.AppImage.sig'), 'Koxora.AppImage.sig');

  const result = manifest(folder, undefined, 'linux');
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(
    await readFile(join(folder, 'candidate.json'), 'utf8'),
  );
  assert.equal(data.profile, 'linux');
  assert.deepEqual(
    data.assets.map(({ name }) => name),
    names,
  );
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

test('signing preflight reports every missing variable and secret in one run', async (t) => {
  const folder = await fixture(t);
  const summary = join(folder, 'summary');
  const unset = Object.fromEntries(
    Object.keys(signingSettings).map((name) => [name, '']),
  );
  const result = cli(['verify-signing'], folder, {
    ...unset,
    HAS_TAURI_SIGNING_PRIVATE_KEY: 'false',
    GITHUB_STEP_SUMMARY: summary,
  });
  assert.equal(result.status, 1, result.stderr);
  const report = await readFile(summary, 'utf8');
  for (const name of Object.keys(signingSettings)) {
    const expected = name.startsWith('HAS_')
      ? `environment secret ${name.slice(4)}`
      : `environment variable ${name}`;
    assert.ok(result.stderr.includes(expected), expected);
    assert.ok(report.includes(expected), expected);
  }
});

test('signing preflight reports malformed public settings without printing their values', async (t) => {
  const folder = await fixture(t);
  const summary = join(folder, 'summary');
  const canary = 'invalid-sign-key';
  const result = cli(['verify-signing'], folder, {
    ...signingSettings,
    RELEASE_UPDATER_ENDPOINT:
      'http://download.example.invalid/desktop/latest.json',
    RELEASE_WINDOWS_SIGN_COMMAND: canary,
    RELEASE_APT_GPG_FINGERPRINT: 'a'.repeat(39),
    GITHUB_STEP_SUMMARY: summary,
  });
  assert.equal(result.status, 1, result.stderr);
  const report = await readFile(summary, 'utf8');
  for (const name of [
    'RELEASE_UPDATER_ENDPOINT',
    'RELEASE_WINDOWS_SIGN_COMMAND',
    'RELEASE_APT_GPG_FINGERPRINT',
  ]) {
    assert.ok(result.stderr.includes(name), name);
    assert.ok(report.includes(name), name);
  }
  assert.ok(!`${result.stdout}${result.stderr}${report}`.includes(canary));
});

test('signing preflight accepts complete settings with the optional credentials omitted', () => {
  const result = cli(['verify-signing'], root, {
    ...signingSettings,
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '',
    RELEASE_WINDOWS_SIGNING_CREDENTIAL: '',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /passed the configuration check/);
});

test('Linux signing preflight requires APT and Tauri settings without Apple or Windows signing', () => {
  const env = {
    ...signingSettings,
    RELEASE_WINDOWS_SIGN_COMMAND: '',
    RELEASE_APPLE_SIGNING_IDENTITY: '',
    APPLE_API_KEY: '',
    APPLE_API_ISSUER: '',
    HAS_APPLE_CERTIFICATE: 'false',
    HAS_APPLE_CERTIFICATE_PASSWORD: 'false',
    HAS_APPLE_API_KEY_CONTENT: 'false',
  };
  for (const fingerprint of ['a'.repeat(40), 'invalid']) {
    assert.notEqual(
      cli(['verify-signing', 'linux'], root, {
        ...env,
        RELEASE_FLATPAK_GPG_FINGERPRINT: fingerprint,
      }).status,
      0,
    );
  }
  const preview = cli(['verify-signing', 'linux-with-tests'], root, env);
  assert.equal(preview.status, 0, preview.stderr);
  const result = cli(['verify-signing', 'linux'], root, env);
  assert.equal(result.status, 0, result.stderr);
  assert.notEqual(cli(['verify-signing', 'full'], root, env).status, 0);
  assert.notEqual(cli(['verify-signing', 'other'], root, env).status, 0);

  for (const name of [
    'HAS_TAURI_SIGNING_PRIVATE_KEY',
    'HAS_RELEASE_APT_GPG_PRIVATE_KEY_BASE64',
    'HAS_RELEASE_FLATPAK_GPG_PRIVATE_KEY_BASE64',
  ]) {
    const missing = cli(['verify-signing', 'linux'], root, {
      ...env,
      [name]: 'false',
    });
    assert.equal(missing.status, 1, missing.stderr);
    assert.ok(missing.stderr.includes(name.slice(4)), missing.stderr);
  }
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

test('collects only labelled standalone test packages and binds them to the Linux release', async (t) => {
  const folder = await fixture(t);
  const stagedDownloads = [];
  for (const [directory, files] of Object.entries({
    ...nativeAssets,
    flatpak: ['Koxora.flatpak'],
  })) {
    await mkdir(join(folder, directory));
    for (const name of files)
      await writeFile(join(folder, directory, name), name);
  }
  assert.notEqual(
    cli(['collect-tests', 'linux', folder, join(folder, 'linux-test'), '0.1.0'])
      .status,
    0,
  );
  for (const platform of ['windows', 'macos']) {
    const target = join(folder, platform + '-test');
    const result = cli(['collect-tests', platform, folder, target, '0.1.0']);
    assert.equal(result.status, 0, result.stderr);
    stagedDownloads.push(...(await readdir(target)));
  }
  assert.deepEqual(stagedDownloads.sort(), [
    'Koxora_0.1.0_test_universal.dmg',
    'Koxora_0.1.0_test_x64.exe',
    'Koxora_0.1.0_test_x64.msi',
  ]);
  const assets = [
    ...nativeAssets.appimage,
    ...nativeAssets.deb,
    ...publishedData,
    ...stagedDownloads,
  ];
  for (const missing of [
    'Koxora_0.1.0_x86_64.flatpak',
    'Koxora_0.1.0_x86_64.flatpak.gpg',
    'Koxora_0.1.0_x86_64.flatpak.asc',
  ]) {
    const incomplete = assets.filter((name) => name !== missing);
    for (const extra of [[], ['Koxora_0.1.0_test_x86_64.flatpak']]) {
      assert.notEqual(
        manifest(
          await staged(t, [...incomplete, ...extra]),
          undefined,
          'linux-with-tests',
        ).status,
        0,
      );
    }
  }
  const complete = await staged(t, assets);
  const result = manifest(complete, undefined, 'linux-with-tests');
  assert.equal(result.status, 0, result.stderr);
  for (const profile of ['full', 'linux'])
    assert.notEqual(
      manifest(await staged(t, assets), undefined, profile).status,
      0,
    );
  for (const extra of [
    [],
    ['Koxora_0.1.0_x64.exe'],
    ['Koxora_0.1.1_test_x64.exe'],
  ]) {
    const invalid = await staged(t, [
      ...assets.filter((name) => !name.endsWith('.exe')),
      ...extra,
    ]);
    assert.notEqual(manifest(invalid, undefined, 'linux-with-tests').status, 0);
  }
});

test('either Linux profile may follow exact test names but preserves signed update channels', async (t) => {
  const previous = join(await fixture(t), 'latest.json');
  const manual = [
    'Koxora_0.1.1_test_x64.exe',
    'Koxora_0.1.1_test_x64.msi',
    'Koxora_0.1.1_test_universal.dmg',
    'Koxora_0.1.1_x86_64.flatpak',
    'Koxora_0.1.1_x86_64.flatpak.gpg',
    'Koxora_0.1.1_x86_64.flatpak.asc',
  ];
  for (const extra of [
    null,
    'Koxora_0.1.1_x64.exe',
    'Koxora_0.1.1_test_x64.msi.sig',
    'Koxora_0.1.0_test_universal.dmg',
    'Koxora.app.tar.gz',
    'Koxora_0.1.1.MSI',
  ]) {
    const names = extra ? [...manual, extra] : manual;
    await writeFile(
      previous,
      JSON.stringify({
        tag_name: 'v0.1.1',
        assets: names.map((name) => ({ name })),
      }),
    );
    for (const profile of ['linux', 'linux-with-tests', 'full']) {
      const result = cli(['verify-previous', profile, previous]);
      assert.equal(
        result.status,
        profile === 'full' || !extra ? 0 : 1,
        profile + ' ' + extra,
      );
    }
  }
});
