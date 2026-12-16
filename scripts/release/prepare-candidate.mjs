import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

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

async function desktopConfig(platform, output) {
  const endpoint = desktopEndpoint(process.env.RELEASE_UPDATER_ENDPOINT);
  const publicKey = process.env.RELEASE_UPDATER_PUBLIC_KEY?.trim();
  if (!publicKey || !/^[A-Za-z0-9+/]+=*$/.test(publicKey)) {
    throw new Error(
      'Configure RELEASE_UPDATER_PUBLIC_KEY with the Tauri updater public key',
    );
  }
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
    const signer = JSON.parse(
      process.env.RELEASE_WINDOWS_SIGN_COMMAND || 'null',
    );
    if (
      typeof signer?.cmd !== 'string' ||
      !signer.cmd.trim() ||
      !Array.isArray(signer.args) ||
      !signer.args.every((arg) => typeof arg === 'string') ||
      signer.args.filter((arg) => arg === '%1').length !== 1
    ) {
      throw new Error(
        'Configure RELEASE_WINDOWS_SIGN_COMMAND with a Tauri signer and a single %1 file argument',
      );
    }
    overlay.bundle.windows = {
      signCommand: { cmd: signer.cmd, args: signer.args },
    };
  }
  if (platform === 'macos') {
    const identity = process.env.RELEASE_APPLE_SIGNING_IDENTITY;
    if (
      !identity?.startsWith('Developer ID Application: ') ||
      !identity.endsWith(')')
    ) {
      throw new Error(
        'Configure RELEASE_APPLE_SIGNING_IDENTITY with an Apple Developer ID Application identity',
      );
    }
    overlay.bundle.macOS = { signingIdentity: identity };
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

async function collectNative(platform, input, output) {
  await mkdir(output);
  for (const [directory, suffix] of nativeBundles[platform]) {
    const source = join(input, directory);
    const matches = (await readdir(source)).filter((name) =>
      name.endsWith(suffix),
    );
    if (matches.length !== 1)
      throw new Error(`Expected one ${suffix} file in ${source}`);
    const [name] = matches;
    const { path } = await requireAsset(source, name);
    await copyFile(path, join(output, name));
  }
}

async function writeManifest(
  directory,
  version,
  sourceCommit,
  candidateTag,
  releaseId,
) {
  verifyVersion(version);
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
  const files = (await readdir(directory)).sort();
  const nativeSuffixes = Object.values(nativeBundles)
    .flat()
    .map(([, suffix]) => suffix);
  if (
    files.length !== nativeSuffixes.length + publishedData.length ||
    new Set(files.map((name) => name.toLowerCase())).size !== files.length ||
    nativeSuffixes.some(
      (suffix) => files.filter((name) => name.endsWith(suffix)).length !== 1,
    ) ||
    publishedData.some((name) => !files.includes(name))
  )
    throw new Error(
      'The staging directory must contain exactly the expected release assets',
    );
  for (const suffix of ['.AppImage', '.exe', '.msi', '.app.tar.gz']) {
    const payload = files.find((name) => name.endsWith(suffix));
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
    schemaVersion: 1,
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
  else if (
    command === 'desktop-config' &&
    args.length === 2 &&
    Object.hasOwn(nativeBundles, args[0])
  )
    await desktopConfig(...args);
  else if (
    command === 'collect-native' &&
    args.length === 3 &&
    Object.hasOwn(nativeBundles, args[0])
  )
    await collectNative(...args);
  else if (command === 'manifest' && args.length === 5)
    await writeManifest(...args);
  else
    throw new Error(
      'Expected verify-version, desktop-config, collect-native, or manifest with its arguments',
    );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
