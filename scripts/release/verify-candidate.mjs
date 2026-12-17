import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const VERSION = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,4})$/;
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const ASSET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const REQUIRED_FILES = [
  'latest.json',
  'apt-repository.tar.gz',
  'studio-web.tar.gz',
  'release-notes.md',
];
const PACKAGE_SUFFIXES = [
  '.AppImage',
  '.deb',
  '.exe',
  '.msi',
  '.dmg',
  '.app.tar.gz',
];
const SIGNED_SUFFIXES = ['.AppImage', '.exe', '.msi', '.app.tar.gz'];
const MAX_CATALOG_BYTES = 128 * 1024;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sameDigest(left, right) {
  return (
    SHA256.test(left) &&
    SHA256.test(right) &&
    timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'))
  );
}

async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

function validateIdentity(candidate, candidateTag, releaseId) {
  const version = VERSION.exec(candidate.version);
  assert(
    candidate.schemaVersion === 1 &&
      version &&
      Number(version[1]) <= 255 &&
      Number(version[2]) <= 255 &&
      Number(version[3]) <= 65_535,
    'Invalid candidate schema or Windows-compatible release version',
  );
  assert(
    COMMIT.test(candidate.sourceCommit),
    'The candidate must name a full commit SHA',
  );
  const suffix = candidateTag.slice(`candidate-${candidate.version}-`.length);
  assert(
    candidateTag.startsWith(`candidate-${candidate.version}-`) &&
      /^\d+-\d+$/.test(suffix) &&
      candidate.candidateTag === candidateTag &&
      candidate.releaseTag === `v${candidate.version}`,
    'The manifest belongs to a different candidate tag',
  );
  assert(
    Number.isSafeInteger(releaseId) &&
      releaseId > 0 &&
      candidate.releaseId === releaseId,
    'The manifest belongs to a different GitHub Release ID',
  );
}

export async function verifyCandidate(
  directory,
  expectedDigest,
  candidateTag,
  releaseId,
) {
  assert(
    SHA256.test(expectedDigest),
    'Supply the SHA-256 digest reviewed for this candidate',
  );
  const path = join(directory, 'candidate.json');
  const info = await lstat(path);
  assert(
    info.isFile() && info.size > 0 && info.size <= 1024 * 1024,
    'Invalid candidate manifest file',
  );
  const bytes = await readFile(path);
  assert(
    sameDigest(
      createHash('sha256').update(bytes).digest('hex'),
      expectedDigest,
    ),
    'The candidate manifest SHA-256 does not match the approval',
  );
  const candidate = JSON.parse(bytes.toString('utf8'));
  validateIdentity(candidate, candidateTag, releaseId);
  assert(
    Array.isArray(candidate.assets) && candidate.assets.length <= 64,
    'Invalid candidate assets list',
  );
  const declared = new Set();
  for (const asset of candidate.assets) {
    assert(
      typeof asset.name === 'string' &&
        ASSET.test(asset.name) &&
        asset.name !== 'candidate.json' &&
        !declared.has(asset.name),
      'Invalid or duplicate candidate asset name',
    );
    assert(
      Number.isSafeInteger(asset.size) &&
        asset.size > 0 &&
        SHA256.test(asset.sha256),
      `Invalid digest or size for ${asset.name}`,
    );
    const artifact = join(directory, asset.name);
    const stat = await lstat(artifact);
    assert(
      stat.isFile() &&
        stat.size === asset.size &&
        sameDigest(await digest(artifact), asset.sha256),
      `The downloaded asset does not match the approved bytes: ${asset.name}`,
    );
    declared.add(asset.name);
  }
  const actual = await readdir(directory);
  assert(
    actual.length === declared.size + 1 &&
      actual.every((name) => name === 'candidate.json' || declared.has(name)),
    'The release contains assets outside the approved manifest',
  );
  for (const file of REQUIRED_FILES)
    assert(declared.has(file), `Candidate is missing ${file}`);
  for (const suffix of PACKAGE_SUFFIXES) {
    const matches = [...declared].filter((name) => name.endsWith(suffix));
    assert(
      matches.length === 1,
      `Expected one ${suffix} package in the candidate`,
    );
    if (SIGNED_SUFFIXES.includes(suffix)) {
      assert(
        declared.has(`${matches[0]}.sig`),
        `Candidate is missing the signature for ${matches[0]}`,
      );
    }
  }
  await readCatalogNotes(join(directory, 'release-notes.md'));
  return candidate;
}

async function readCatalogNotes(notesPath) {
  const notes = (await readFile(notesPath, 'utf8'))
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:#{1,6}|[-*])\s+/u, '')
        .replace(
          / in https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)$/u,
          ' (#$1)',
        ),
    )
    .filter((line) => line && !line.startsWith('**Full Changelog**:'));
  assert(
    notes.length > 0 &&
      notes.length <= 150 &&
      notes.every((line) => line.length <= 500) &&
      Buffer.byteLength(JSON.stringify(notes)) < MAX_CATALOG_BYTES - 4096,
    'Release notes are empty or too large for the download catalog',
  );
  return notes;
}

export async function createCatalog(
  notesPath,
  version,
  publishedAt,
  repository,
  output,
) {
  assert(
    VERSION.test(version) &&
      !Number.isNaN(Date.parse(publishedAt)) &&
      /^[\w.-]+\/[\w.-]+$/.test(repository),
    'Invalid publication metadata',
  );
  const notes = await readCatalogNotes(notesPath);
  const catalog = {
    schemaVersion: 1,
    releases: [
      {
        version,
        publishedAt: new Date(publishedAt).toISOString(),
        channel: 'stable',
        notes: { en: notes },
        releaseUrl: `https://github.com/${repository}/releases/tag/v${version}`,
      },
    ],
  };
  await writeFile(output, `${JSON.stringify(catalog, null, 2)}\n`, {
    flag: 'wx',
  });
}

async function main(args) {
  const [command, ...values] = args;
  if (command === 'verify' && values.length === 4) {
    const [directory, expectedDigest, candidateTag, releaseId] = values;
    const candidate = await verifyCandidate(
      directory,
      expectedDigest,
      candidateTag,
      Number(releaseId),
    );
    process.stdout.write(`${JSON.stringify(candidate)}\n`);
    return;
  }
  if (command === 'catalog' && values.length === 5) {
    await createCatalog(...values);
    return;
  }
  throw new Error(
    'Use verify DIR SHA256 CANDIDATE_TAG RELEASE_ID or catalog NOTES VERSION PUBLISHED_AT REPO OUTPUT',
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
