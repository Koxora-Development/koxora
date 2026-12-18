import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createCatalog, verifyCandidate } from './verify-candidate.mjs';

const candidateTag = 'candidate-0.1.1-1000-1';
const releaseId = 42;
const notes = [
  '## Changes',
  '* Render structured labels by @contributor in https://github.com/Koxora-Development/koxora/pull/42',
  '**Full Changelog**: https://github.com/Koxora-Development/koxora/compare/v0.1.0...v0.1.1',
].join('\n');

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function fixture(t, profile) {
  const directory = await mkdtemp(join(tmpdir(), 'koxora-candidate-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const nativeDesktop = [
    'Koxora.exe',
    'Koxora.exe.sig',
    'Koxora.msi',
    'Koxora.msi.sig',
    'Koxora.dmg',
    'Koxora.app.tar.gz',
    'Koxora.app.tar.gz.sig',
  ];
  const assets = [
    'Koxora.AppImage',
    'Koxora.AppImage.sig',
    'Koxora.deb',
    ...(profile === 'linux-with-tests'
      ? [
          'Koxora_0.1.1_test_x64.exe',
          'Koxora_0.1.1_test_x64.msi',
          'Koxora_0.1.1_test_universal.dmg',
          'Koxora_0.1.1_x86_64.flatpak',
          'Koxora_0.1.1_x86_64.flatpak.gpg',
          'Koxora_0.1.1_x86_64.flatpak.asc',
        ]
      : profile === 'linux'
        ? []
        : nativeDesktop),
    'latest.json',
    'apt-repository.tar.gz',
    'studio-web.tar.gz',
    'release-notes.md',
  ];
  const entries = [];
  for (const name of assets) {
    const bytes = Buffer.from(
      name === 'release-notes.md'
        ? notes
        : name === 'latest.json'
          ? JSON.stringify({
              version: '0.1.1',
              platforms: {
                'linux-x86_64-appimage': {
                  url: 'https://github.com/Koxora-Development/koxora/releases/download/v0.1.1/Koxora.AppImage',
                  signature: 'signed',
                },
              },
            })
          : `bytes of ${name}`,
    );
    await writeFile(join(directory, name), bytes);
    entries.push({ name, sha256: digest(bytes), size: bytes.byteLength });
  }
  const manifest = {
    schemaVersion: profile === 'linux-with-tests' ? 2 : 1,
    ...(profile === 'linux-with-tests' && {
      flatpakFingerprint: 'B'.repeat(40),
    }),
    version: '0.1.1',
    sourceCommit: 'a'.repeat(40),
    candidateTag,
    releaseTag: 'v0.1.1',
    releaseId,
    ...(profile === undefined ? {} : { profile }),
    assets: entries,
  };
  const bytes = JSON.stringify(manifest);
  await writeFile(join(directory, 'candidate.json'), bytes);
  return { directory, manifest, sha256: digest(bytes) };
}

test('accepts only the approved manifest and its assets', async (t) => {
  const { directory, manifest, sha256 } = await fixture(t);
  assert.deepEqual(
    await verifyCandidate(directory, sha256, candidateTag, releaseId),
    manifest,
  );
  await assert.rejects(
    verifyCandidate(directory, '0'.repeat(64), candidateTag, releaseId),
    /approval/,
  );
  await assert.rejects(
    verifyCandidate(directory, sha256, candidateTag, releaseId + 1),
    /Release ID/,
  );
  await writeFile(
    join(directory, 'Koxora.msi'),
    'b'.repeat('bytes of Koxora.msi'.length),
  );
  await assert.rejects(
    verifyCandidate(directory, sha256, candidateTag, releaseId),
    /approved bytes: Koxora.msi/,
  );
});

test('rejects stray assets and a manifest without the MSI signature', async (t) => {
  const { directory, manifest, sha256 } = await fixture(t);
  const stray = join(directory, 'stray.zip');
  await writeFile(stray, 'not approved');
  await assert.rejects(
    verifyCandidate(directory, sha256, candidateTag, releaseId),
    /outside the approved manifest/,
  );
  await rm(stray);
  await rm(join(directory, 'Koxora.msi.sig'));
  manifest.assets = manifest.assets.filter(
    ({ name }) => name !== 'Koxora.msi.sig',
  );
  const bytes = JSON.stringify(manifest);
  await writeFile(join(directory, 'candidate.json'), bytes);
  await assert.rejects(
    verifyCandidate(directory, digest(bytes), candidateTag, releaseId),
    /signature for Koxora.msi/,
  );
});

test('requires the complete signed Linux profile and rejects relabelled assets', async (t) => {
  const { directory, manifest, sha256 } = await fixture(t, 'linux');
  assert.deepEqual(
    await verifyCandidate(directory, sha256, candidateTag, releaseId),
    manifest,
  );
  async function replaceManifest(changes) {
    const bytes = JSON.stringify({ ...manifest, ...changes });
    await writeFile(join(directory, 'candidate.json'), bytes);
    return digest(bytes);
  }
  await assert.rejects(
    verifyCandidate(
      directory,
      await replaceManifest({ profile: 'full' }),
      candidateTag,
      releaseId,
    ),
    /Expected one \.exe package/,
  );
  await assert.rejects(
    verifyCandidate(
      directory,
      await replaceManifest({ profile: 'other' }),
      candidateTag,
      releaseId,
    ),
    /platform profile/,
  );
  const stray = Buffer.from('Unexpected unsigned Windows installer');
  await writeFile(join(directory, 'Unexpected.exe'), stray);
  const assets = [
    ...manifest.assets,
    { name: 'Unexpected.exe', sha256: digest(stray), size: stray.length },
  ];
  await assert.rejects(
    verifyCandidate(
      directory,
      await replaceManifest({ assets }),
      candidateTag,
      releaseId,
    ),
    /outside the candidate platform profile/,
  );
});

test('publishes the same approved notes as a website catalog entry', async (t) => {
  const { directory } = await fixture(t);
  const output = join(directory, 'release-notes.json');
  await createCatalog(
    join(directory, 'release-notes.md'),
    '0.1.1',
    '2026-12-16T22:00:00Z',
    'Koxora-Development/koxora',
    output,
  );
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), {
    schemaVersion: 1,
    releases: [
      {
        version: '0.1.1',
        publishedAt: '2026-12-16T22:00:00.000Z',
        channel: 'stable',
        notes: {
          en: ['Changes', 'Render structured labels by @contributor (#42)'],
        },
        releaseUrl:
          'https://github.com/Koxora-Development/koxora/releases/tag/v0.1.1',
      },
    ],
  });
});

test('catalog lists only approved installers and a canonical scoped APT source', async (t) => {
  const { directory, manifest } = await fixture(t, 'linux');
  const output = join(directory, 'release-notes.json');
  const input = [
    join(directory, 'release-notes.md'),
    '0.1.1',
    '2026-12-16T22:00:00Z',
    'Koxora-Development/koxora',
    output,
  ];
  const publication = {
    candidate: manifest,
    aptIndex: 'https://apt.koxora.app/koxora/dists/stable/InRelease',
    fingerprint: 'A'.repeat(40),
  };
  await createCatalog(...input, publication);
  const [entry] = JSON.parse(await readFile(output, 'utf8')).releases;
  assert.deepEqual(
    entry.downloads,
    manifest.assets.filter(({ name }) => /(?:\.AppImage|\.deb)$/.test(name)),
  );
  assert.deepEqual(entry.apt, {
    baseUrl: 'https://apt.koxora.app/koxora/',
    fingerprint: publication.fingerprint,
  });
  for (const aptIndex of [
    'https://koxora.app.example.org/dists/stable/InRelease',
    'http://koxora.app/dists/stable/InRelease',
    'https://koxora.app/apt/../dists/stable/InRelease',
    'https://koxora.app/apt/dists/stable/InRelease?key=other',
    'https://koxora.app:8443/apt/dists/stable/InRelease',
    'https://koxora.app/apt/dists/unstable/InRelease',
  ]) {
    await assert.rejects(
      createCatalog(...input, { ...publication, aptIndex }),
      /signed APT index/,
    );
  }
});

test('test downloads remain separate from stable packages and the updater', async (t) => {
  const { directory, manifest, sha256 } = await fixture(t, 'linux-with-tests');
  const candidate = await verifyCandidate(
    directory,
    sha256,
    candidateTag,
    releaseId,
  );
  const catalog = join(directory, 'release-notes.json');
  await createCatalog(
    join(directory, 'release-notes.md'),
    candidate.version,
    '2026-12-17T10:00:00Z',
    'Koxora-Development/koxora',
    catalog,
    {
      candidate,
      aptIndex: 'https://apt.koxora.app/dists/stable/InRelease',
      fingerprint: 'A'.repeat(40),
    },
  );
  const [entry] = JSON.parse(await readFile(catalog, 'utf8')).releases;
  assert.equal(entry.downloads.length, 6);
  assert.deepEqual(
    entry.downloads
      .filter((item) => item.test)
      .map((item) => item.name)
      .sort(),
    [
      'Koxora_0.1.1_test_universal.dmg',
      'Koxora_0.1.1_test_x64.exe',
      'Koxora_0.1.1_test_x64.msi',
    ],
  );
  assert.deepEqual(
    entry.downloads.find((item) => item.name.endsWith('.flatpak')),
    {
      ...manifest.assets.find((item) => item.name.endsWith('.flatpak')),
      flatpakFingerprint: 'B'.repeat(40),
    },
  );
  await rm(catalog);
  for (const flatpakFingerprint of [undefined, 'not-a-key', 'B'.repeat(39)]) {
    const invalid = JSON.stringify({ ...manifest, flatpakFingerprint });
    await writeFile(join(directory, 'candidate.json'), invalid);
    await assert.rejects(
      verifyCandidate(directory, digest(invalid), candidateTag, releaseId),
      /Flatpak signing/,
    );
  }
  const changedFeed = Buffer.from(
    JSON.stringify({
      version: '0.1.1',
      platforms: { 'windows-x86_64-msi': { url: 'test.msi' } },
    }),
  );
  await writeFile(join(directory, 'latest.json'), changedFeed);
  Object.assign(
    manifest.assets.find((item) => item.name === 'latest.json'),
    {
      sha256: digest(changedFeed),
      size: changedFeed.length,
    },
  );
  const bytes = JSON.stringify(manifest);
  await writeFile(join(directory, 'candidate.json'), bytes);
  await assert.rejects(
    verifyCandidate(directory, digest(bytes), candidateTag, releaseId),
    /outside the signed AppImage/,
  );
});
