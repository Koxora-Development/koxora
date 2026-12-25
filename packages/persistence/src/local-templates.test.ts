import { expect, it } from 'vitest';
import {
  createProject,
  parseProject,
  ProjectError,
  serializeProject,
} from '@koxora/project';
import { richFixture } from '../../project/src/fixture';
import { LocalTemplateRepository, marketplaceTemplateStatus } from './index';

class MemoryTemplateStore {
  records = new Map<string, string>();

  async keys() {
    return [...this.records.keys()];
  }

  async read(id: string) {
    return this.records.get(id) ?? null;
  }

  async write(id: string, expected: string | null, value: string) {
    if ((this.records.get(id) ?? null) !== expected)
      throw new ProjectError('conflict');
    this.records.set(id, value);
  }

  async remove(id: string, expected: string) {
    if (this.records.get(id) !== expected) throw new ProjectError('conflict');
    this.records.delete(id);
  }
}

it('preserves an independent reusable snapshot with all document and asset data', async () => {
  const store = new MemoryTemplateStore();
  const project = await richFixture();
  const expected = await parseProject(await serializeProject(project));
  const id = project.manifest.projectId;
  const summary = await new LocalTemplateRepository(store).save(project);

  project.documents[1].pages[0].nodes[0].content.text = 'Changed source';
  const repository = new LocalTemplateRepository(store);
  expect(await repository.list()).toEqual([
    {
      id,
      title: expected.manifest.title,
      updatedAt: expected.manifest.updatedAt,
      documents: 5,
      pages: 6,
    },
  ]);
  expect(summary).toEqual((await repository.list())[0]);
  const opened = await repository.open(id);
  expect(opened).toEqual(expected);
  opened.documents[1].pages[0].nodes[0].content.text = 'Changed instance';
  expect(await repository.open(id)).toEqual(expected);
});

it('validates new templates, uses insert-only writes and removes only the requested record', async () => {
  const store = new MemoryTemplateStore();
  const repository = new LocalTemplateRepository(store);
  const first = createProject(
    'First',
    () => crypto.randomUUID(),
    '2026-11-22T08:00:00.000Z',
  );
  const second = createProject(
    'Second',
    () => crypto.randomUUID(),
    '2026-11-23T08:00:00.000Z',
  );
  const firstSummary = await repository.save(first);
  const secondSummary = await repository.save(second);

  first.manifest.title = 'Conflicting title';
  await expect(repository.save(first)).rejects.toMatchObject({
    code: 'conflict',
  });
  await expect(
    repository.save({ ...first, documents: [] }),
  ).rejects.toMatchObject({ code: 'invalid' });
  expect(await repository.list()).toEqual([secondSummary, firstSummary]);

  await repository.remove(firstSummary.id);
  await repository.remove(firstSummary.id);
  await expect(repository.open(firstSummary.id)).rejects.toMatchObject({
    code: 'missing',
  });
  expect(await repository.list()).toEqual([secondSummary]);
});

it('isolates damaged records and protects a concurrently replaced record from deletion', async () => {
  const store = new MemoryTemplateStore();
  const repository = new LocalTemplateRepository(store);
  const project = createProject(
    'Valid',
    () => crypto.randomUUID(),
    '2026-11-23T08:00:00.000Z',
  );
  const summary = await repository.save(project);
  const damaged = crypto.randomUUID();
  store.records.set(damaged, '{broken');
  const badDate = crypto.randomUUID();
  store.records.set(
    badDate,
    JSON.stringify({
      summary: { ...summary, id: badDate, updatedAt: 'invalid' },
      snapshot: await serializeProject(project),
    }),
  );
  expect(await repository.list()).toEqual([summary]);
  await expect(repository.open(damaged)).rejects.toMatchObject({
    code: 'invalid',
  });

  const remove = store.remove.bind(store);
  store.remove = async (id, expected) => {
    store.records.set(id, 'replacement');
    return remove(id, expected);
  };
  await expect(repository.remove(summary.id)).rejects.toMatchObject({
    code: 'conflict',
  });
  expect(await store.read(summary.id)).toBe('replacement');
});

const source = { key: 'koxora/office/en', sha256: 'a'.repeat(64) };
const timestamp = '2026-12-21T08:00:00.000Z';
function workbook() {
  const project = createProject('Office', () => crypto.randomUUID(), timestamp);
  return (id: string, time: string) => {
    const result = structuredClone(project);
    result.manifest.projectId = id;
    result.manifest.createdAt = time;
    result.manifest.updatedAt = time;
    return result;
  };
}

it('uses one insert-only key for concurrent confirmations and supports removal and reinstall', async () => {
  const store = new MemoryTemplateStore();
  const first = new LocalTemplateRepository(store);
  const other = new LocalTemplateRepository(store);
  const copy = workbook();
  const results = await Promise.all([
    first.saveMarketplace(source, copy, []),
    other.saveMarketplace(source, copy, []),
  ]);
  expect(results.sort()).toEqual([false, true]);
  const list = await first.list();
  expect(list).toHaveLength(1);
  expect(marketplaceTemplateStatus(list, source)).toBe('saved');
  const { id, updatedAt } = list[0];
  const saved = await first.open(id);
  expect(saved).toEqual(
    await parseProject(await serializeProject(copy(id, updatedAt))),
  );
  expect(JSON.stringify(saved)).not.toContain(source.key);
  await other.remove(id, updatedAt);
  expect(marketplaceTemplateStatus(await first.list(), source)).toBe('new');
  expect(await first.saveMarketplace(source, copy, [])).toBe(true);
  await expect(other.remove(id, timestamp)).rejects.toMatchObject({
    code: 'conflict',
  });
  expect(await first.list()).toHaveLength(1);
});

it('retains existing versions, explicit local copies, different publishers, locales and template IDs', async () => {
  const store = new MemoryTemplateStore();
  const repository = new LocalTemplateRepository(store);
  const copy = workbook();
  const local = await repository.save(copy(crypto.randomUUID(), timestamp));
  const original = await store.read(local.id);
  expect(await repository.saveMarketplace(source, copy)).toBe(true);
  const update = { ...source, sha256: 'b'.repeat(64) };
  expect(marketplaceTemplateStatus(await repository.list(), update)).toBe(
    'update',
  );
  const changed = (id: string, time: string) => {
    const project = copy(id, time);
    project.documents[0].pages[0].title = 'Updated page';
    return project;
  };
  expect(await repository.saveMarketplace(update, changed)).toBe(true);
  for (const key of [
    'koxora/office/de',
    'artist/office/en',
    'koxora/other/en',
  ]) {
    const variant = { ...source, key };
    expect(marketplaceTemplateStatus(await repository.list(), variant)).toBe(
      'new',
    );
    expect(await repository.saveMarketplace(variant, copy)).toBe(true);
  }
  const templates = await repository.list();
  expect(templates).toHaveLength(6);
  expect(marketplaceTemplateStatus(templates, source)).toBe('saved');
  expect(marketplaceTemplateStatus(templates, update)).toBe('saved');
  expect(await store.read(local.id)).toBe(original);
  for (const item of templates) {
    const expected =
      item.marketplace?.sha256 === update.sha256 ? changed : copy;
    expect(await repository.open(item.id)).toEqual(
      await parseProject(
        await serializeProject(expected(item.id, item.updatedAt)),
      ),
    );
  }
});

it('recognizes an exact older archive while preserving other copies and same-title edits', async () => {
  const store = new MemoryTemplateStore();
  const repository = new LocalTemplateRepository(store);
  const copy = workbook();
  async function legacy(edited: boolean) {
    const project = copy(crypto.randomUUID(), timestamp);
    if (edited)
      project.documents[0].pages[0].extensions['org.example.future'] = {
        custom: true,
      };
    const summary = await repository.save(project);
    const snapshot = await serializeProject(project);
    const raw = JSON.stringify({ summary, snapshot });
    store.records.set(summary.id, raw);
    return { id: summary.id, raw, snapshot };
  }
  const changed = await legacy(true);
  const current = await legacy(false);
  const extra = await legacy(false);
  const before = await repository.list();
  const results = await Promise.all([
    repository.saveMarketplace(source, copy, before),
    repository.saveMarketplace(source, copy, before),
  ]);
  expect(results).toEqual([false, false]);
  const saved = await repository.list();
  expect(saved).toHaveLength(3);
  expect(marketplaceTemplateStatus(saved, source)).toBe('saved');
  expect(await store.read(changed.id)).toBe(changed.raw);
  expect(await store.read(extra.id)).toBe(extra.raw);
  expect(JSON.parse((await store.read(current.id))!).snapshot).toBe(
    current.snapshot,
  );
  await repository.remove(current.id);
  await repository.remove(extra.id);
  expect(await repository.saveMarketplace(source, copy)).toBe(true);
  expect(await store.read(changed.id)).toBe(changed.raw);
});

it('skips unrelated archives in a large, already loaded library', async () => {
  const store = new MemoryTemplateStore();
  const repository = new LocalTemplateRepository(store);
  const copy = workbook();
  const templates = Array.from({ length: 1000 }, (_, i) => ({
    id: crypto.randomUUID(),
    updatedAt: timestamp,
    title: i % 2 ? 'Another title' : 'Office',
    documents: 1,
    pages: i % 2 ? 1 : 2,
    legacy: true as const,
  }));
  store.read = async () => {
    throw new Error('Unnecessary archive read');
  };
  store.keys = async () => {
    throw new Error('Unnecessary rescan');
  };
  expect(await repository.saveMarketplace(source, copy, templates)).toBe(true);
});

it('never overwrites a conflicting key or trusts malformed Marketplace metadata', async () => {
  const store = new MemoryTemplateStore();
  const repository = new LocalTemplateRepository(store);
  const copy = workbook();
  for (const patch of [{ key: '../office/en' }, { sha256: 'invalid' }]) {
    await expect(
      repository.saveMarketplace({ ...source, ...patch }, copy),
    ).rejects.toMatchObject({ code: 'invalid' });
  }
  await repository.saveMarketplace(source, copy);
  const [item] = await repository.list();
  const local = copy(item.id, timestamp);
  const raw = JSON.stringify({
    summary: { ...item, marketplace: { key: source.key, sha256: 'invalid' } },
    snapshot: await serializeProject(local),
    local: true,
  });
  store.records.set(item.id, raw);
  expect(marketplaceTemplateStatus(await repository.list(), source)).toBe(
    'new',
  );
  await expect(
    repository.saveMarketplace(source, copy, []),
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(await store.read(item.id)).toBe(raw);
});
