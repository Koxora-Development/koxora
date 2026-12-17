import { createHash, createPublicKey, verify } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';

const options = {
  profile: { type: 'string' },
  version: { type: 'string' },
  'base-url': { type: 'string' },
  'public-key': { type: 'string' },
  appimage: { type: 'string' },
  nsis: { type: 'string' },
  mac: { type: 'string' },
  msi: { type: 'string' },
};
const compoundFileMagic = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const msiDatabaseClass = Buffer.from('84100c0000000000c000000000000046', 'hex');

// Match SemVer 2.0.0, including the Rust semver parser's u64 numeric bounds.
const semver =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const maxVersionNumber = 2n ** 64n - 1n;

function parseBaseUrl(value) {
  const url = URL.parse(value);
  if (
    !url ||
    !/^https:\/\/[^/@]+(?:\/|$)/i.test(value) ||
    /[\s\p{Cc}\\?#]/u.test(value)
  ) {
    throw new Error(
      '--base-url must be an absolute HTTPS asset directory URL without credentials, a query, or a fragment',
    );
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

function requireFile(path, maxSize = Infinity) {
  const info = statSync(path, { throwIfNoEntry: false });
  if (!info?.isFile() || info.size === 0 || info.size > maxSize) {
    throw new Error(`Missing or invalid file ${path}`);
  }
}

function isMsi(path) {
  const file = openSync(path, 'r');
  try {
    const header = Buffer.alloc(512);
    if (
      readSync(file, header, 0, header.length, 0) !== header.length ||
      !header.subarray(0, compoundFileMagic.length).equals(compoundFileMagic) ||
      header.readUInt16LE(28) !== 0xfffe
    ) {
      return false;
    }
    const version = header.readUInt16LE(26);
    const sectorShift = header.readUInt16LE(30);
    if (
      (version !== 3 || sectorShift !== 9) &&
      (version !== 4 || sectorShift !== 12)
    ) {
      return false;
    }
    // The first directory sector starts with the root storage entry. Its CLSID identifies the database.
    const offset = (header.readUInt32LE(48) + 1) * 2 ** sectorShift;
    const root = Buffer.alloc(128);
    return (
      readSync(file, root, 0, root.length, offset) === root.length &&
      root[66] === 5 &&
      root.subarray(80, 96).equals(msiDatabaseClass)
    );
  } finally {
    closeSync(file);
  }
}

function decodeBase64(value) {
  const bytes = Buffer.from(value, 'base64');
  return bytes.toString('base64') === value ? bytes : null;
}

function readTauriBox(path, label) {
  requireFile(path, 4096);
  const encoded = readFileSync(path, 'utf8');
  const bytes = decodeBase64(encoded);
  const text = bytes?.toString('utf8');
  if (!bytes || !bytes.equals(Buffer.from(text, 'utf8'))) {
    throw new Error(`Invalid base64 Tauri ${label} in ${path}`);
  }
  return { encoded, lines: text.split('\n') };
}

function readPublicKey(path) {
  const { lines } = readTauriBox(path, 'public key');
  const [untrustedComment, keyLine, lastLine, ...tail] = lines;
  const packet = decodeBase64(keyLine ?? '');
  if (
    !untrustedComment.startsWith('untrusted comment: ') ||
    packet?.length !== 42 ||
    packet.toString('latin1', 0, 2) !== 'Ed' ||
    lastLine !== '' ||
    tail.length > 0
  ) {
    throw new Error(`Invalid Minisign public key in ${path}`);
  }
  return {
    id: packet.subarray(2, 10),
    key: createPublicKey({
      key: {
        kty: 'OKP',
        crv: 'Ed25519',
        x: packet.subarray(10).toString('base64url'),
      },
      format: 'jwk',
    }),
  };
}

async function verifySignature(path, name, version, publicKey) {
  const signaturePath = `${path}.sig`;
  const { encoded, lines } = readTauriBox(signaturePath, 'signature');
  const [
    untrustedComment,
    packet,
    trustedComment,
    globalSignature,
    lastLine,
    ...tail
  ] = lines;
  const signedPacket = decodeBase64(packet ?? '');
  const signedComment = decodeBase64(globalSignature ?? '');
  const trustedCommentPrefix = 'trusted comment: ';
  if (
    untrustedComment !== 'untrusted comment: signature from tauri secret key' ||
    signedPacket?.length !== 74 ||
    signedPacket.toString('latin1', 0, 2) !== 'ED' ||
    !trustedComment?.startsWith(trustedCommentPrefix) ||
    signedComment?.length !== 64 ||
    lastLine !== '' ||
    tail.length > 0
  ) {
    throw new Error(`Invalid Minisign envelope in ${signaturePath}`);
  }
  if (!signedPacket.subarray(2, 10).equals(publicKey.id)) {
    throw new Error(
      `Signature in ${signaturePath} was made with a different public key`,
    );
  }

  // Tauri CLI 2.12.6 uses Minisign's ED packet: the file is hashed with
  // BLAKE2b-512, and the trusted comment is signed with the file signature.
  const payloadSignature = signedPacket.subarray(10);
  const comment = trustedComment.slice(trustedCommentPrefix.length);
  const commentMessage = Buffer.concat([
    payloadSignature,
    Buffer.from(comment),
  ]);
  if (!verify(null, commentMessage, publicKey.key, signedComment)) {
    throw new Error(`Invalid trusted comment signature in ${signaturePath}`);
  }

  const [timestamp, signedFile, signedVersion, ...extraFields] =
    comment.split('\t');
  if (
    !/^timestamp:[0-9]+$/.test(timestamp) ||
    signedFile !== `file:${name}` ||
    signedVersion !== `version:${version}` ||
    extraFields.length > 0
  ) {
    throw new Error(
      `Signature in ${signaturePath} does not match ${name} at version ${version}`,
    );
  }

  const hash = createHash('blake2b512');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (!verify(null, hash.digest(), publicKey.key, payloadSignature)) {
    throw new Error(`Invalid payload signature for ${path}`);
  }
  return encoded;
}

async function platformEntry(path, suffix, baseUrl, version, publicKey) {
  const name = basename(path);
  if (
    !name.endsWith(suffix) ||
    name.length === suffix.length ||
    /[\p{Cc}\\]/u.test(name)
  ) {
    throw new Error(`Expected a ${suffix} artifact, received ${path}`);
  }
  requireFile(path);
  if (suffix === '.msi' && !isMsi(path)) {
    throw new Error(`Expected a Windows Installer database in ${path}`);
  }
  return {
    url: new URL(encodeURIComponent(name), baseUrl).href,
    signature: await verifySignature(path, name, version, publicKey),
  };
}

try {
  const { values } = parseArgs({ options });
  const { profile = 'full', version, appimage, nsis, mac, msi } = values;
  if (profile !== 'full' && profile !== 'linux')
    throw new Error('--profile must be full or linux');
  if (
    profile === 'linux' &&
    [nsis, mac, msi].some((file) => file !== undefined)
  )
    throw new Error(
      '--profile linux supports only the AppImage update payload',
    );

  for (const name of [
    'version',
    'base-url',
    'public-key',
    'appimage',
    ...(profile === 'full' ? ['nsis', 'mac'] : []),
  ]) {
    if (!values[name]) throw new Error(`Missing required option --${name}`);
  }
  const parts = semver.exec(version);
  if (
    !parts ||
    parts
      .slice(1)
      .some((part) => part.length > 20 || BigInt(part) > maxVersionNumber)
  ) {
    throw new Error('--version must be a semantic version such as 1.2.3');
  }
  const baseUrl = parseBaseUrl(values['base-url']);
  const publicKey = readPublicKey(values['public-key']);
  const macEntry =
    profile === 'full'
      ? await platformEntry(mac, '.app.tar.gz', baseUrl, version, publicKey)
      : undefined;
  const platforms = {
    'linux-x86_64-appimage': await platformEntry(
      appimage,
      '.AppImage',
      baseUrl,
      version,
      publicKey,
    ),
  };
  if (profile === 'full') {
    platforms['windows-x86_64-nsis'] = await platformEntry(
      nsis,
      '.exe',
      baseUrl,
      version,
      publicKey,
    );
    platforms['darwin-aarch64-app'] = macEntry;
    platforms['darwin-x86_64-app'] = macEntry;
  }
  if (msi !== undefined) {
    platforms['windows-x86_64-msi'] = await platformEntry(
      msi,
      '.msi',
      baseUrl,
      version,
      publicKey,
    );
  }

  console.log(JSON.stringify({ version, platforms }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
