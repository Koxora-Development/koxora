import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('./build-desktop-update-feed.mjs', import.meta.url),
);

const version = '1.2.3-rc.1+build.5';
// Generated with Tauri CLI 2.12.6 signer generate and signer sign --app-version.
// The payload bytes are the object keys below. Only the public key was retained.
const publicKeyLine =
  'RWQ+ASvBOBVbbvzYp0ni3VKVXQeCsNaqYpFU7plTF+yKTNvy4MBR4vWA';
const artifacts = {
  appimage: {
    name: 'Koxora #1%_amd64.AppImage',
    timestamp: 1797447374,
    packet:
      'RUQ+ASvBOBVbbpOk26Gi61afcAC5PrjHCM2wcCcyTswLkwWvZnkHkHQd4hr/jnOMIHtkArS3NgCAfqE9fuOImixbc8CYJHuIOAE=',
    commentSignature:
      'KA7IK/hP46xE9CfJWnGHpY4ivAz2OiX8dE4Rgp+nF5Qf7S1OXfhZtRuhP1FMWxU0XgsHzFsPtWwgogH0PMU+AQ==',
  },
  nsis: {
    name: 'Koxora_1.2.3_x64-setup.exe',
    timestamp: 1797447374,
    packet:
      'RUQ+ASvBOBVbbvIhbuQwHRddX86GRqKQMkidAfXgu6yYR32Y6fJ5AqLRJQjtW1FTk3zrAWHpk4Kix/N2kGf7MLtzXk3QJbvcdw4=',
    commentSignature:
      'A4ENOm6ghdbnqHCM3Ol6116xWcbVjugXX3jt9LZ8f72xK+AUCuW22TII+ZPWEFVM3AC3IdaMirZV36t4i+S4AQ==',
  },
  mac: {
    name: 'Koxora.app.tar.gz',
    timestamp: 1797447375,
    packet:
      'RUQ+ASvBOBVbbjIoy0OypTjltoTWSzgDuLUMd0CnkD5sfZdQFdZ3vTmEEwpedCpB09raR+5fYcbQPdlB5K7wbLeHK5YRkr5/cgk=',
    commentSignature:
      'glH3WeZIIs48qL0tbA/8KSil3WcNfG2MUm68aZ5p6Uk3zOTrogzvaU4LfkmSk5qU9CHRrtcJkHWnnIsOwZoDDg==',
  },
};

function makeFixture(context) {
  const directory = mkdtempSync(join(tmpdir(), 'koxora-update-feed-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const args = {
    version,
    'base-url': 'https://downloads.example.invalid/v1.2.3',
    'public-key': join(directory, 'tauri.pub'),
  };
  writeFileSync(
    args['public-key'],
    Buffer.from(
      `untrusted comment: minisign public key: 6E5B1538C12B013E\n${publicKeyLine}\n`,
    ).toString('base64'),
  );
  const signatures = {};
  for (const [
    platform,
    { name, packet, timestamp, commentSignature },
  ] of Object.entries(artifacts)) {
    const path = join(directory, name);
    const signature = Buffer.from(
      [
        'untrusted comment: signature from tauri secret key',
        packet,
        `trusted comment: timestamp:${timestamp}\tfile:${name}\tversion:${version}`,
        commentSignature,
        '',
      ].join('\n'),
    ).toString('base64');
    writeFileSync(path, platform);
    writeFileSync(`${path}.sig`, signature);
    args[platform] = path;
    signatures[platform] = signature;
  }
  return { args, signatures };
}

function run(args) {
  return spawnSync(
    process.execPath,
    [
      script,
      ...Object.entries(args).flatMap(([name, value]) => [`--${name}`, value]),
    ],
    { encoding: 'utf8' },
  );
}

function assertFailed(result, message) {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, message);
}

test('emits installer-qualified entries and shares the universal macOS payload', (context) => {
  const { args, signatures } = makeFixture(context);
  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  const directory = `${args['base-url']}/`;
  const mac = {
    url: `${directory}Koxora.app.tar.gz`,
    signature: signatures.mac,
  };
  assert.deepEqual(JSON.parse(result.stdout), {
    version: args.version,
    platforms: {
      'linux-x86_64-appimage': {
        url: `${directory}Koxora%20%231%25_amd64.AppImage`,
        signature: signatures.appimage,
      },
      'windows-x86_64-nsis': {
        url: `${directory}Koxora_1.2.3_x64-setup.exe`,
        signature: signatures.nsis,
      },
      'darwin-aarch64-app': mac,
      'darwin-x86_64-app': mac,
    },
  });
});

test('rejects invalid flags, release versions and asset directory URLs', () => {
  assertFailed(run({}), /Missing required option --version/);
  const requiredArgs = {
    'public-key': '-',
    mac: '-',
    nsis: '-',
    appimage: '-',
  };
  for (const version of [
    '01.2.3',
    '1.2.3-01',
    '1.2.3+',
    '18446744073709551616.0.0',
  ]) {
    assertFailed(
      run({ ...requiredArgs, version, 'base-url': '-' }),
      /--version must be a semantic version/,
    );
  }
  for (const url of [
    'http://example.invalid/path',
    'https:///example.invalid/path',
    'https://example.invalid/path?',
    'https://example.invalid/path#fragment',
    'https://user:password@example.invalid/path',
    'https://example.invalid\\path',
    '//example.invalid/path',
  ]) {
    assertFailed(
      run({
        ...requiredArgs,
        version: '1.2.3',
        'base-url': url,
      }),
      /--base-url must be an absolute HTTPS asset directory URL/,
    );
  }
});

test('rejects missing packages, incorrect package types and mismatched or malformed signatures', (context) => {
  const { args, signatures } = makeFixture(context);
  assertFailed(
    run({ ...args, mac: args.appimage }),
    /Expected a \.app\.tar\.gz artifact/,
  );
  assertFailed(
    run({ ...args, mac: `${args.mac}.missing.app.tar.gz` }),
    /Missing or invalid file/,
  );
  assertFailed(
    run({ ...args, version: '1.2.4' }),
    /does not match .* version 1\.2\.4/,
  );
  writeFileSync(`${args.mac}.sig`, signatures.appimage);
  assertFailed(run(args), /does not match .* version 1\.2\.3/);
  writeFileSync(
    `${args.mac}.sig`,
    Buffer.from('not a Minisign envelope').toString('base64'),
  );
  assertFailed(run(args), /Invalid Minisign envelope/);
  writeFileSync(`${args.mac}.sig`, 'not a base64 signature');
  assertFailed(run(args), /Invalid base64 Tauri signature/);
  rmSync(`${args.mac}.sig`);
  assertFailed(run(args), /Missing or invalid file .*\.sig/);
});

test('rejects a wrong key, a modified payload and a forged version comment', (context) => {
  const { args, signatures } = makeFixture(context);
  const originalKey = readFileSync(args['public-key'], 'utf8');
  const wrongPublicKey =
    'RWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3';
  writeFileSync(
    args['public-key'],
    Buffer.from(
      `untrusted comment: another public key\n${wrongPublicKey}\n`,
    ).toString('base64'),
  );
  assertFailed(run(args), /was made with a different public key/);
  writeFileSync(args['public-key'], originalKey);

  writeFileSync(args.appimage, 'appimagE');
  assertFailed(run(args), /Invalid payload signature.*AppImage/);
  writeFileSync(args.appimage, 'appimage');

  const forgedSignature = Buffer.from(signatures.mac, 'base64')
    .toString('utf8')
    .replace(version, '1.2.4');
  writeFileSync(
    `${args.mac}.sig`,
    Buffer.from(forgedSignature).toString('base64'),
  );
  assertFailed(
    run({ ...args, version: '1.2.4' }),
    /Invalid trusted comment signature/,
  );
});
