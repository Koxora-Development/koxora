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
// Non-MSI payloads contain the object keys below. Only the public key was retained.
const publicKeyLine =
  'RWRz2LpZx+si3DUyQ+A4JCqLNozmVAyh5W9Ejz0dY0XGyWRM6VvycjKY';
const artifacts = {
  appimage: {
    name: 'Koxora #1%_amd64.AppImage',
    timestamp: 1797459742,
    packet:
      'RURz2LpZx+si3KbDnjjoIWuO3+BDFZqVn/m6mqNWOacLjuYuMgpC1pFr0KshgBnWjwly8RBo4Ih/ZNvNYtlQ7x5HNmaQBEE+BAo=',
    commentSignature:
      'mVYc1AaS/TXDoa2RHONMgidVrPUvbqxKjMl+L8xx7/ik4tpEbcFLf1fDyW6pcraCoH8FBzJ9ymGmJCBDRlX8Cw==',
  },
  nsis: {
    name: 'Koxora_1.2.3_x64-setup.exe',
    timestamp: 1797459742,
    packet:
      'RURz2LpZx+si3EsuJfVgteYF5gcAB+hc5sHDLoZARXck7nHSFHQ/riRaXoWsKqbfCnokzuSPwpGquTFVoWPsajqVPO23MSesOgw=',
    commentSignature:
      'yMmPhjyytfWV9hztAOTn9xcvOpgolbYCup0nH3QFFi8nVRgzm48a+Eyjej9q4La8SwvcZ5tm/dc4yLQyPGwFCw==',
  },
  mac: {
    name: 'Koxora.app.tar.gz',
    timestamp: 1797459743,
    packet:
      'RURz2LpZx+si3JAF9bUUD6tHKPwhw+2iW65uGEPxnSz+HqxRxCYKAjCQR+drlgDetwOubS2QqGXC5+BN4E9rm+78Oj2S6n1logw=',
    commentSignature:
      'oV7/mKRR18/aMhUynCUVMoQEQJaIuR4kG0fic4D9uDvIDbgIoEZp34c19P8fo4WcSdPS+4fKnDeTXlJ5MaO4Aw==',
  },
  msi: {
    name: 'Koxora_1.2.3_x64_en-US.msi',
    timestamp: 1797459743,
    packet:
      'RURz2LpZx+si3A4Tq+Bm8rCbgRfpPPprqfPY0/4iyN9uR3616ovHqDNxqiRKmqNQWcIWx1i4+FTLo7jlHsALMox4SWhvoxxT4gs=',
    commentSignature:
      'HWTbU8j3Qsm1s96A+HCjGgv3f84FfXDSPhpFe2RWkxJqQDKyn7veUxm22jYxzOKNV8C0hKcvX6at49LVgC5NAA==',
  },
};
const olderMsi = {
  name: artifacts.msi.name,
  timestamp: 1797459743,
  packet:
    'RURz2LpZx+si3B89wWq8VgwXjsL5o8HlgTV8Wg4gZx152H0h5EzEj41HRrDMyT9YXa0xRU1hmjpZLk2VYuPYyb4WzPLB8nf//QE=',
  commentSignature:
    'TDOeFqMcgd734MvCeEhnyjhQuIrBAKTZObAXinwd6GuuTOQLdj02xQ747+4DqT3XFQZYoBj2DfejgSfMe5UlDw==',
};
const msiRootClassOffset = 512 + 80;

function msiPayload() {
  // Minimal compound file header and root storage for the MSI format check.
  const payload = Buffer.alloc(1024);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(payload);
  payload.writeUInt16LE(3, 26);
  payload.writeUInt16LE(0xfffe, 28);
  payload.writeUInt16LE(9, 30);
  payload[512 + 66] = 5;
  Buffer.from('84100c0000000000c000000000000046', 'hex').copy(
    payload,
    msiRootClassOffset,
  );
  return payload;
}

function signedArtifact(
  { name, packet, timestamp, commentSignature },
  signedVersion,
) {
  return Buffer.from(
    [
      'untrusted comment: signature from tauri secret key',
      packet,
      `trusted comment: timestamp:${timestamp}\tfile:${name}\tversion:${signedVersion}`,
      commentSignature,
      '',
    ].join('\n'),
  ).toString('base64');
}

function makeFixture(context, { includeMsi = false } = {}) {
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
      `untrusted comment: minisign public key: DC22EBC759BAD873\n${publicKeyLine}\n`,
    ).toString('base64'),
  );
  const signatures = {};
  for (const [platform, artifact] of Object.entries(artifacts)) {
    if (platform === 'msi' && !includeMsi) continue;
    const path = join(directory, artifact.name);
    const signature = signedArtifact(artifact, version);
    writeFileSync(path, platform === 'msi' ? msiPayload() : platform);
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

test('emits separate NSIS and MSI update entries with their respective signatures', (context) => {
  const { args, signatures } = makeFixture(context, { includeMsi: true });
  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  const { platforms } = JSON.parse(result.stdout);
  assert.deepEqual(platforms['windows-x86_64-msi'], {
    url: `${args['base-url']}/${artifacts.msi.name}`,
    signature: signatures.msi,
  });
  assert.deepEqual(platforms['windows-x86_64-nsis'], {
    url: `${args['base-url']}/${artifacts.nsis.name}`,
    signature: signatures.nsis,
  });
  assert.equal(platforms['windows-x86_64'], undefined);
});

test('emits only a verified AppImage entry for the explicit Linux profile', (context) => {
  const { args, signatures } = makeFixture(context, { includeMsi: true });
  const linuxArgs = {
    version,
    'base-url': args['base-url'],
    'public-key': args['public-key'],
    appimage: args.appimage,
  };
  const result = run({ ...linuxArgs, profile: 'linux' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    version,
    platforms: {
      'linux-x86_64-appimage': {
        url: `${args['base-url']}/Koxora%20%231%25_amd64.AppImage`,
        signature: signatures.appimage,
      },
    },
  });
  for (const platform of ['nsis', 'msi', 'mac']) {
    assertFailed(
      run({ ...linuxArgs, profile: 'linux', [platform]: args[platform] }),
      /supports only the AppImage update payload/,
    );
  }
  assertFailed(run(linuxArgs), /Missing required option --nsis/);
  assertFailed(run({ ...linuxArgs, profile: 'other' }), /--profile must be/);
  writeFileSync(args.appimage, 'appimagE');
  assertFailed(
    run({ ...linuxArgs, profile: 'linux' }),
    /Invalid payload signature.*AppImage/,
  );
});

test('rejects mislabeled MSI payloads and missing, stale or invalid MSI signatures', (context) => {
  const { args, signatures } = makeFixture(context, { includeMsi: true });
  assertFailed(run({ ...args, msi: args.nsis }), /Expected a \.msi artifact/);
  writeFileSync(args.msi, readFileSync(args.nsis));
  assertFailed(run(args), /Expected a Windows Installer database/);
  const otherCompoundFile = msiPayload();
  otherCompoundFile.fill(0, msiRootClassOffset, msiRootClassOffset + 16);
  writeFileSync(args.msi, otherCompoundFile);
  assertFailed(run(args), /Expected a Windows Installer database/);

  const tamperedMsi = msiPayload();
  tamperedMsi[tamperedMsi.length - 1] = 0xff;
  writeFileSync(args.msi, tamperedMsi);
  assertFailed(run(args), /Invalid payload signature.*\.msi/);
  writeFileSync(args.msi, msiPayload());

  const signaturePath = `${args.msi}.sig`;
  writeFileSync(signaturePath, signedArtifact(olderMsi, '1.2.2'));
  assertFailed(run(args), /does not match .*\.msi at version 1\.2\.3/);
  writeFileSync(signaturePath, signatures.nsis);
  assertFailed(run(args), /does not match .*\.msi at version 1\.2\.3/);
  rmSync(signaturePath);
  assertFailed(run(args), /Missing or invalid file .*\.msi\.sig/);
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
