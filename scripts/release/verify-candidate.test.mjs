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

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'koxora-candidate-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const assets = [
    'Koxora.AppImage',
    'Koxora.AppImage.sig',
    'Koxora.deb',
    'Koxora.exe',
    'Koxora.exe.sig',
    'Koxora.msi',
    'Koxora.msi.sig',
    'Koxora.dmg',
    'Koxora.app.tar.gz',
    'Koxora.app.tar.gz.sig',
    'latest.json',
    'apt-repository.tar.gz',
    'studio-web.tar.gz',
    'release-notes.md',
  ];
  const entries = [];
  for (const name of assets) {
    const bytes = Buffer.from(
      name === 'release-notes.md' ? notes : `bytes of ${name}`,
    );
    await writeFile(join(directory, name), bytes);
    entries.push({ name, sha256: digest(bytes), size: bytes.byteLength });
  }
  const manifest = {
    schemaVersion: 1,
    version: '0.1.1',
    sourceCommit: 'a'.repeat(40),
    candidateTag,
    releaseTag: 'v0.1.1',
    releaseId,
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
