import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  appendFile,
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { flatpakFiles, testPackages } from './verify-candidate.mjs';

const versionPattern = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,4})$/;
const commitPattern = /^[a-f0-9]{40}$/;
const assetPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const tauriDirectory = 'apps/studio-desktop/src-tauri';
const nativeBundles = {
  linux: [
    ['appimage', '.AppImage'],
    ['appimage', '.AppImage.sig'],
    ['deb', '.deb'],
  ],
  windows: [
    ['nsis', '.exe'],
    ['nsis', '.exe.sig'],
    ['msi', '.msi'],
    ['msi', '.msi.sig'],
  ],
  macos: [
    ['dmg', '.dmg'],
    ['macos', '.app.tar.gz'],
    ['macos', '.app.tar.gz.sig'],
  ],
};
const publishedData = [
  'apt-repository.tar.gz',
  'latest.json',
  'release-notes.md',
  'studio-web.tar.gz',
];

function verifyProfile(profile) {
  if (!['full', 'linux', 'linux-with-tests'].includes(profile))
    throw new Error(
      'Expected the full, linux or linux-with-tests release profile',
    );
}

function verifyVersion(version) {
  const parts = version?.match(versionPattern);
  if (
    !parts ||
    Number(parts[1]) > 255 ||
    Number(parts[2]) > 255 ||
    Number(parts[3]) > 65535
  ) {
    throw new Error(
      'Expected a stable version MAJOR.MINOR.PATCH within Windows Installer version limits',
    );
  }
}

// Either Linux profile may follow a release containing only manual test
// installers. Never drop a signed Windows or macOS update channel.
async function verifyPrevious(profile, path) {
  verifyProfile(profile);
  if (profile === 'full') return;
  const { tag_name: tag, assets } = JSON.parse(await readFile(path, 'utf8'));
  const version = tag?.slice(1);
  verifyVersion(version);
  const tests = testPackages(version);
  if (
    tag !== 'v' + version ||
    !Array.isArray(assets) ||
    !assets.length ||
    !assets.every(
      ({ name }) =>
        typeof name === 'string' &&
        (!/\.(exe|msi|dmg|app\.tar\.gz)(\.sig)?$/i.test(name) ||
          tests.includes(name)),
    )
  )
    throw new Error(
      'A previous signed Windows or macOS package requires the full profile',
    );
}

async function verifySourceVersion(version) {
  verifyVersion(version);
  for (const path of [
    'package.json',
    'apps/studio-desktop/package.json',
    'apps/studio-web/package.json',
    `${tauriDirectory}/tauri.conf.json`,
  ]) {
    const config = JSON.parse(await readFile(path, 'utf8'));
    if (config.version !== version)
      throw new Error(`${path} does not declare ${version}`);
  }
  const cargo = await readFile(`${tauriDirectory}/Cargo.toml`, 'utf8');
  const cargoLock = await readFile(`${tauriDirectory}/Cargo.lock`, 'utf8');
  if (
    cargo.match(
      /\[package\]\r?\nname = "koxora-desktop"\r?\nversion = "([^"\r\n]+)"/,
    )?.[1] !== version ||
    cargoLock.match(
      /\[\[package\]\]\r?\nname = "koxora-desktop"\r?\nversion = "([^"\r\n]+)"/,
    )?.[1] !== version
  ) {
    throw new Error(
      `The desktop Rust manifest and lockfile must both declare ${version}`,
    );
  }
}

function desktopEndpoint(value) {
  const url = URL.parse(value ?? '');
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith('/latest.json') ||
    !/^[A-Za-z0-9.-]+$/.test(url.hostname) ||
    /[\s\p{Cc}\\]/u.test(value)
  )
    throw new Error(
      'RELEASE_UPDATER_ENDPOINT must be an HTTPS latest.json URL',
    );
  return url;
}

function updaterPublicKey(value) {
  const publicKey = value?.trim();
  if (!publicKey || !/^[A-Za-z0-9+/]+=*$/.test(publicKey)) {
    throw new Error(
      'Configure RELEASE_UPDATER_PUBLIC_KEY with the Tauri updater public key',
    );
  }
  return publicKey;
}

function windowsSignCommand(value) {
  const message =
    'Configure RELEASE_WINDOWS_SIGN_COMMAND with a Tauri signer and a single %1 file argument';
  let signer;
  try {
    signer = JSON.parse(value ?? 'null');
  } catch {
    throw new Error(message);
  }
  if (
    typeof signer?.cmd !== 'string' ||
    !signer.cmd.trim() ||
    !Array.isArray(signer.args) ||
    !signer.args.every((arg) => typeof arg === 'string') ||
    signer.args.filter((arg) => arg === '%1').length !== 1
  ) {
    throw new Error(message);
  }
  return { cmd: signer.cmd, args: signer.args };
}

function appleSigningIdentity(value) {
  if (
    !value?.startsWith('Developer ID Application: ') ||
    !value.endsWith(')')
  ) {
    throw new Error(
      'Configure RELEASE_APPLE_SIGNING_IDENTITY with an Apple Developer ID Application identity',
    );
  }
  return value;
}

async function verifySigningConfiguration(env, profile = 'full') {
  verifyProfile(profile);
  const variables = {
    RELEASE_UPDATER_ENDPOINT: desktopEndpoint,
    RELEASE_UPDATER_PUBLIC_KEY: updaterPublicKey,
    ...(profile === 'full' && {
      RELEASE_WINDOWS_SIGN_COMMAND: windowsSignCommand,
      RELEASE_APPLE_SIGNING_IDENTITY: appleSigningIdentity,
      APPLE_API_KEY: null,
      APPLE_API_ISSUER: null,
    }),
    RELEASE_FLATPAK_GPG_FINGERPRINT(value) {
      if (
        !/^[0-9a-f]{40}$/i.test(value) ||
        value.toUpperCase() === env.RELEASE_APT_GPG_FINGERPRINT?.toUpperCase()
      ) {
        throw new Error(
          'Provide a separate 40-digit RELEASE_FLATPAK_GPG_FINGERPRINT',
        );
      }
    },
    RELEASE_APT_GPG_FINGERPRINT(value) {
      if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value)) {
        throw new Error('Provide the full RELEASE_APT_GPG_FINGERPRINT');
      }
    },
  };
  const requiredSecrets = [
    'TAURI_SIGNING_PRIVATE_KEY',
    'RELEASE_APT_GPG_PRIVATE_KEY_BASE64',
    'RELEASE_FLATPAK_GPG_PRIVATE_KEY_BASE64',
  ];
  if (profile === 'full')
    requiredSecrets.push(
      'APPLE_CERTIFICATE',
      'APPLE_CERTIFICATE_PASSWORD',
      'APPLE_API_KEY_CONTENT',
    );
  const problems = [];
  for (const [name, validate] of Object.entries(variables)) {
    const value = env[name];
    if (!value?.trim()) {
      problems.push(`Add the environment variable ${name}.`);
      continue;
    }
    try {
      validate?.(value);
    } catch (error) {
      problems.push(error.message);
    }
  }
  for (const name of requiredSecrets) {
    if (env[`HAS_${name}`] !== 'true') {
      problems.push(`Add the environment secret ${name}.`);
    }
  }
  const success =
    'The required signing inputs and public settings passed the configuration check.';
  if (env.GITHUB_STEP_SUMMARY) {
    const detail = problems.length
      ? 'Update these settings in `release-signing`.\n\n' +
        problems.map((problem) => `- ${problem}`).join('\n')
      : success;
    await appendFile(
      env.GITHUB_STEP_SUMMARY,
      `## Release signing configuration\n\n${detail}\n`,
    );
  }
  if (problems.length) throw new Error(problems.join('\n'));
  console.log(success);
}

async function desktopConfig(platform, output) {
  const endpoint = desktopEndpoint(process.env.RELEASE_UPDATER_ENDPOINT);
  const publicKey = updaterPublicKey(process.env.RELEASE_UPDATER_PUBLIC_KEY);
  const config = JSON.parse(
    await readFile(`${tauriDirectory}/tauri.conf.json`, 'utf8'),
  );
  const csp = config.app.security.csp;
  if (!csp.includes('connect-src '))
    throw new Error('Expected the desktop connect-src policy');
  const overlay = {
    app: {
      security: {
        csp: csp.replace('connect-src ', `connect-src ${endpoint.origin} `),
      },
    },
    bundle: { createUpdaterArtifacts: true },
    plugins: {
      updater: {
        endpoints: [endpoint.href],
        pubkey: publicKey,
        requireSignedVersion: true,
      },
    },
  };
  if (platform === 'windows') {
    overlay.bundle.windows = {
      signCommand: windowsSignCommand(process.env.RELEASE_WINDOWS_SIGN_COMMAND),
    };
  }
  if (platform === 'macos') {
    overlay.bundle.macOS = {
      signingIdentity: appleSigningIdentity(
        process.env.RELEASE_APPLE_SIGNING_IDENTITY,
      ),
    };
  }
  await writeFile(output, `${JSON.stringify(overlay, null, 2)}\n`, {
    flag: 'wx',
  });
}

async function requireAsset(directory, name) {
  if (!assetPattern.test(name))
    throw new Error(`Invalid release asset name: ${name}`);
  const path = join(directory, name);
  const file = await lstat(path);
  if (!file.isFile() || file.size === 0)
    throw new Error(`Expected a non-empty regular file: ${path}`);
  return { path, size: file.size };
}

async function collectNative(platform, input, output, testVersion) {
  if (testVersion !== undefined) verifyVersion(testVersion);
  const tests = testVersion === undefined ? [] : testPackages(testVersion);
  const bundles =
    testVersion === undefined
      ? nativeBundles[platform]
      : nativeBundles[platform].filter(([, suffix]) =>
          ['.exe', '.msi', '.dmg'].includes(suffix),
        );
  await mkdir(output);
  for (const [directory, suffix] of bundles) {
    const source = join(input, directory);
    const matches = (await readdir(source)).filter((name) =>
      name.endsWith(suffix),
    );
    if (matches.length !== 1)
      throw new Error(`Expected one ${suffix} file in ${source}`);
    const [name] = matches;
    const { path } = await requireAsset(source, name);
    const target =
      testVersion === undefined
        ? name
        : tests.find((test) => test.endsWith(suffix));
    await copyFile(path, join(output, target));
  }
}

async function writeManifest(
  directory,
  version,
  sourceCommit,
  candidateTag,
  releaseId,
  profile = 'full',
) {
  verifyVersion(version);
  verifyProfile(profile);
  if (!commitPattern.test(sourceCommit))
    throw new Error('Expected a full lowercase source commit SHA');
  if (
    !candidateTag?.startsWith(`candidate-${version}-`) ||
    !/^[1-9]\d*-[1-9]\d*$/.test(
      candidateTag.slice(`candidate-${version}-`.length),
    )
  )
    throw new Error('Invalid candidate tag');
  if (
    !/^[1-9]\d*$/.test(releaseId) ||
    !Number.isSafeInteger(Number(releaseId))
  ) {
    throw new Error('Invalid GitHub draft release ID');
  }
  const flatpakFingerprint =
    process.env.RELEASE_FLATPAK_GPG_FINGERPRINT?.toUpperCase();
  if (!flatpakFingerprint || !/^[0-9A-F]{40}$/.test(flatpakFingerprint))
    throw new Error('Expected the verified Flatpak primary fingerprint');
  const required = [...publishedData, ...flatpakFiles(version)];
  const files = (await readdir(directory)).sort();
  const bundles =
    profile === 'full'
      ? Object.values(nativeBundles).flat()
      : nativeBundles.linux;
  const tests = profile === 'linux-with-tests' ? testPackages(version) : [];
  const nativeSuffixes = bundles.map(([, suffix]) => suffix);
  if (
    files.length !== nativeSuffixes.length + required.length + tests.length ||
    tests.some((name) => !files.includes(name)) ||
    files.some((name) => name.includes('_test_') && !tests.includes(name)) ||
    new Set(files.map((name) => name.toLowerCase())).size !== files.length ||
    nativeSuffixes.some(
      (suffix) => files.filter((name) => name.endsWith(suffix)).length !== 1,
    ) ||
    required.some((name) => !files.includes(name))
  )
    throw new Error(
      'The staging directory must contain exactly the expected release assets',
    );
  for (const suffix of nativeSuffixes.filter((suffix) =>
    suffix.endsWith('.sig'),
  )) {
    const payload = files.find((name) => name.endsWith(suffix.slice(0, -4)));
    if (!files.includes(`${payload}.sig`))
      throw new Error(`Missing signature for ${payload}`);
  }
  const assets = [];
  for (const name of files) {
    const { path, size } = await requireAsset(directory, name);
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(path)) digest.update(chunk);
    assets.push({ name, sha256: digest.digest('hex'), size });
  }
  const manifest = {
    schemaVersion: 2,
    flatpakFingerprint,
    profile,
    version,
    sourceCommit,
    candidateTag,
    releaseTag: `v${version}`,
    releaseId: Number(releaseId),
    assets,
  };
  const data = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(directory, 'candidate.json'), data, { flag: 'wx' });
  process.stdout.write(`${createHash('sha256').update(data).digest('hex')}\n`);
}

try {
  const [, , command, ...args] = process.argv;
  if (command === 'verify-version' && args.length === 1)
    await verifySourceVersion(...args);
  else if (command === 'verify-previous' && args.length === 2)
    await verifyPrevious(...args);
  else if (command === 'verify-signing' && args.length <= 1)
    await verifySigningConfiguration(process.env, ...args);
  else if (
    command === 'desktop-config' &&
    args.length === 2 &&
    Object.hasOwn(nativeBundles, args[0])
  )
    await desktopConfig(...args);
  else if (
    ((command === 'collect-native' && args.length === 3) ||
      (command === 'collect-tests' &&
        args.length === 4 &&
        ['windows', 'macos'].includes(args[0]))) &&
    Object.hasOwn(nativeBundles, args[0])
  )
    await collectNative(...args);
  else if (command === 'manifest' && [5, 6].includes(args.length))
    await writeManifest(...args);
  else
    throw new Error(
      'Expected verify-version, verify-previous, verify-signing, desktop-config, collect-native, collect-tests, or manifest with its arguments',
    );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
