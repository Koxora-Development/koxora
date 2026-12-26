import { expect, it, vi } from 'vitest';
import {
  createProject,
  ProjectError,
  parseProject,
  serializeProject,
  sha256,
  encodeBase64,
  decodeBase64,
  DEFAULT_LIMITS,
} from '@koxora/project';
import {
  IndexedDbStore,
  BatchRecovery,
  NativeStore,
  ProjectRepository,
  PartialBatchError,
  PartialTransferError,
  PendingTransferDraftError,
  type SnapshotStore,
} from './index';
import { readZip, writeZip } from '../../project/src/zip';
class MemoryStore implements SnapshotStore {
  data = new Map<string, string>();
  fail = false;
  async keys() {
    return [...this.data.keys()];
  }
  async read(id: string) {
    return this.data.get(id) ?? null;
  }
  async write(id: string, expected: string | null, value: string) {
    if (this.fail) throw new ProjectError('storage');
    if ((this.data.get(id) ?? null) !== expected)
      throw new ProjectError('conflict');
    this.data.set(id, value);
  }
  async remove(id: string, expected: string) {
    if (this.fail) throw new ProjectError('storage');
    if (this.data.get(id) !== expected || JSON.parse(expected).deleted !== true)
      throw new ProjectError('conflict');
    this.data.delete(id);
  }
}
it('rechecks permission after serializing a new project', async () => {
  const { store, repo, project } = setup();
  let granted = true;
  const save = repo.save(project, null, () => granted);
  granted = false;
  await expect(save).rejects.toMatchObject({ code: 'conflict' });
  expect(store.data.size).toBe(0);
});
function setup() {
  const store = new MemoryStore();
  return {
    store,
    repo: new ProjectRepository(store),
    project: createProject(
      'First',
      () => crypto.randomUUID(),
      '2026-10-20T00:00:00.000Z',
    ),
  };
}
it('creates, lists, reopens and retains one previous version without degrading it on redundant save', async () => {
  const { repo, project } = setup();
  const first = await repo.save(project, null);
  project.manifest.title = 'Second';
  const second = await repo.save(project, first);
  expect(await repo.save(project, second)).toBe(second);
  expect(
    (await repo.open(project.manifest.projectId)).project.manifest.title,
  ).toBe('Second');
  expect(
    (await repo.open(project.manifest.projectId, true)).project.manifest.title,
  ).toBe('First');
  expect(await repo.list()).toEqual([
    {
      id: project.manifest.projectId,
      title: 'Second',
      updatedAt: project.manifest.updatedAt,
      documents: 1,
      pages: 1,
    },
  ]);
});
it('failed and conflicting writes retain the committed version', async () => {
  const { repo, store, project } = setup();
  const token = await repo.save(project, null);
  project.manifest.title = 'Other tab';
  await repo.save(project, token);
  await expect(
    repo.save(
      { ...project, manifest: { ...project.manifest, title: 'Stale tab' } },
      token,
    ),
  ).rejects.toThrow(new ProjectError('conflict'));
  store.fail = true;
  await expect(repo.save(project, null)).rejects.toThrow(
    new ProjectError('storage'),
  );
  expect(
    (await repo.open(project.manifest.projectId)).project.manifest.title,
  ).toBe('Other tab');
});
it('recovers a corrupt current document explicitly and preserves the corrupt source', async () => {
  const { repo, store, project } = setup();
  const first = await repo.save(project, null);
  project.manifest.title = 'Second';
  const second = await repo.save(project, first);
  const data = JSON.parse(second);
  data.current = '{';
  store.data.set(project.manifest.projectId, JSON.stringify(data));
  await expect(repo.open(project.manifest.projectId)).rejects.toThrow(
    ProjectError,
  );
  expect(await repo.list()).toEqual([
    { id: project.manifest.projectId, title: null },
  ]);
  const recovered = await repo.open(project.manifest.projectId, true);
  await repo.save(recovered.project, recovered.token);
  expect(
    (await repo.open(project.manifest.projectId)).project.manifest.title,
  ).toBe('First');
  expect(JSON.parse(store.data.get(project.manifest.projectId)!).previous).toBe(
    '{',
  );
});
it('does not fall back silently on unsupported data, malformed envelopes or missing backup', async () => {
  const { repo, store, project } = setup();
  await repo.save(project, null);
  await expect(repo.open(project.manifest.projectId, true)).rejects.toThrow(
    new ProjectError('missing'),
  );
  store.data.set(project.manifest.projectId, 'null');
  await expect(repo.open(project.manifest.projectId)).rejects.toThrow(
    new ProjectError('invalid'),
  );
  await expect(repo.open('missing')).rejects.toThrow(
    new ProjectError('missing'),
  );
});
it('translates unavailable browser storage and native failures to stable error codes', async () => {
  const browser = new IndexedDbStore(() => {
    throw new Error('disabled');
  });
  await expect(browser.keys()).rejects.toThrow(new ProjectError('storage'));
  const native = new NativeStore(async () => {
    throw 'conflict';
  });
  await expect(native.write('id', null, '')).rejects.toThrow(
    new ProjectError('conflict'),
  );
  const failed = new NativeStore(async () => {
    throw new Error('disk full');
  });
  await expect(failed.read('id')).rejects.toThrow(new ProjectError('storage'));
});
it('preserves unsupported current data when explicitly recovering an older save', async () => {
  const { repo, store, project } = setup();
  const first = await repo.save(project, null);
  const future = JSON.parse(first);
  const files = await readZip(
    decodeBase64(future.current.slice('koxora-zip:'.length)),
    DEFAULT_LIMITS,
  );
  const document = JSON.parse(new TextDecoder().decode(files['manifest.json']));
  document.schemaVersion = '2.0.0';
  document.future = 'must survive';
  future.previous = future.current;
  files['manifest.json'] = new TextEncoder().encode(JSON.stringify(document));
  future.current =
    'koxora-zip:' + encodeBase64(writeZip(files, DEFAULT_LIMITS));
  await expect(parseProject(future.current)).rejects.toMatchObject({
    code: 'unsupported',
  });
  store.data.set(project.manifest.projectId, JSON.stringify(future));
  const recovered = await repo.open(project.manifest.projectId, true);
  const next = await repo.save(recovered.project, recovered.token);
  expect(JSON.parse(next).previous).toBe(future.current);
});
it('uses an explicit native generation backup when the envelope is corrupt, preserving original bytes', async () => {
  const { repo, store, project } = setup();
  const good = await repo.save(project, null);
  const withBackup: SnapshotStore = {
    keys: () => store.keys(),
    read: (id) => store.read(id),
    write: (id, expected, next) => store.write(id, expected, next),
    readPrevious: async () => good,
  };
  store.data.set(project.manifest.projectId, '{broken');
  const nativeRepo = new ProjectRepository(withBackup);
  const recovered = await nativeRepo.open(project.manifest.projectId, true);
  const next = await nativeRepo.save(recovered.project, recovered.token);
  expect(JSON.parse(next).recoverySource).toBe('{broken');
  expect((await nativeRepo.open(project.manifest.projectId)).project).toEqual(
    await parseProject(await serializeProject(project)),
  );
});
it('isolates unreadable records while still listing healthy projects', async () => {
  const { repo, store, project } = setup();
  await repo.save(project, null);
  const mixed: SnapshotStore = {
    keys: async () => [project.manifest.projectId, 'unreadable'],
    read: async (id) => {
      if (id === 'unreadable') throw new ProjectError('storage');
      return store.read(id);
    },
    write: (...args) => store.write(...args),
  };
  expect(await new ProjectRepository(mixed).list()).toEqual([
    {
      id: project.manifest.projectId,
      title: 'First',
      updatedAt: project.manifest.updatedAt,
      documents: 1,
      pages: 1,
    },
    { id: 'unreadable', title: null },
  ]);
});
it('bounds archive loading while listing multiple saved projects', async () => {
  const { repo, store, project } = setup();
  await repo.save(project, null);
  const second = createProject(
    'Second',
    () => crypto.randomUUID(),
    '2026-10-21T00:00:00.000Z',
  );
  await repo.save(second, null);
  let active = 0,
    peak = 0;
  const measured: SnapshotStore = {
    keys: () => store.keys(),
    read: async (id) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      const result = await store.read(id);
      active--;
      return result;
    },
    write: (...args) => store.write(...args),
  };
  expect(await new ProjectRepository(measured).list()).toEqual([
    {
      id: project.manifest.projectId,
      title: 'First',
      updatedAt: project.manifest.updatedAt,
      documents: 1,
      pages: 1,
    },
    {
      id: second.manifest.projectId,
      title: 'Second',
      updatedAt: second.manifest.updatedAt,
      documents: 1,
      pages: 1,
    },
  ]);
  expect(peak).toBe(1);
});

it('trashes and restores complete snapshots with CAS protection and unchanged recovery versions', async () => {
  const { repo, project, store } = setup(),
    key = project.manifest.projectId;
  const first = await repo.save(project, null);
  project.manifest.title = 'Second';
  const second = await repo.save(project, first);
  const removed = await repo.setDeleted(key, second, true);
  expect(await repo.list()).toEqual([]);
  expect(await repo.list(true)).toMatchObject([{ id: key, title: 'Second' }]);
  await expect(repo.open(key)).rejects.toThrow();
  await expect(repo.save(project, second)).rejects.toThrow(
    new ProjectError('conflict'),
  );
  await expect(repo.setDeleted(key, second, false)).rejects.toThrow(
    new ProjectError('conflict'),
  );
  expect(JSON.parse(removed).current).toEqual(JSON.parse(second).current);
  expect(JSON.parse(removed).previous).toEqual(JSON.parse(second).previous);
  store.fail = true;
  await expect(repo.setDeleted(key, removed, false)).rejects.toThrow(
    new ProjectError('storage'),
  );
  expect(await repo.list()).toEqual([]);
  store.fail = false;
  await repo.setDeleted(key, removed, false);
  expect(await repo.list(true)).toEqual([]);
  expect((await repo.open(key)).project.manifest.title).toBe('Second');
  expect((await repo.open(key, true)).project.manifest.title).toBe('First');
});

it('permanently removes a trashed record with its recovery payload while preserving unrelated projects', async () => {
  const { repo, project, store } = setup();
  const key = project.manifest.projectId;
  const first = await repo.save(project, null);
  project.manifest.title = 'Updated before trash';
  const second = await repo.save(project, first);
  const trashed = await repo.setDeleted(key, second, true);
  const unrelated = createProject(
    'Keep',
    () => crypto.randomUUID(),
    project.manifest.updatedAt,
  );
  const keep = await repo.save(unrelated, null);
  const withRecovery = JSON.stringify({
    ...JSON.parse(trashed),
    recoverySource: 'opaque damaged source',
  });
  await store.write(key, trashed, withRecovery);
  await repo.purge(key, withRecovery);
  expect(await store.read(key)).toBeNull();
  expect(await repo.list(true)).toEqual([]);
  await expect(repo.open(key)).rejects.toMatchObject({ code: 'missing' });
  await expect(repo.open(key, true, true)).rejects.toMatchObject({
    code: 'missing',
  });
  expect(await store.read(unrelated.manifest.projectId)).toBe(keep);
  // A deliberately reimported portable file may reuse a locally purged identity.
  await repo.save(project, null);
  expect((await repo.open(key)).project.manifest.title).toBe(
    'Updated before trash',
  );
});
it('purge rejects active, restored, stale, malformed and unavailable records without deleting them', async () => {
  const { repo, project, store } = setup();
  const key = project.manifest.projectId;
  const active = await repo.save(project, null);
  await expect(repo.purge(key, active)).rejects.toMatchObject({
    code: 'conflict',
  });
  expect(await store.read(key)).toBe(active);
  const trashed = await repo.setDeleted(key, active, true);
  store.fail = true;
  await expect(repo.purge(key, trashed)).rejects.toMatchObject({
    code: 'storage',
  });
  expect(await store.read(key)).toBe(trashed);
  store.fail = false;
  const restored = await repo.setDeleted(key, trashed, false);
  await expect(repo.purge(key, trashed)).rejects.toMatchObject({
    code: 'conflict',
  });
  await expect(repo.purge('../outside', trashed)).rejects.toMatchObject({
    code: 'invalid',
  });
  await expect(repo.purge(key, '{broken')).rejects.toMatchObject({
    code: 'invalid',
  });
  expect(await store.read(key)).toBe(restored);
  const withoutRemove: SnapshotStore = {
    keys: () => store.keys(),
    read: (id) => store.read(id),
    write: (...args) => store.write(...args),
  };
  const retrash = await repo.setDeleted(key, restored, true);
  await expect(
    new ProjectRepository(withoutRemove).purge(key, retrash),
  ).rejects.toMatchObject({ code: 'storage' });
  expect(await store.read(key)).toBe(retrash);
});
it('native purge uses only the fixed project command and guards active records before IPC', async () => {
  const calls: {
    command: string;
    args: Record<string, unknown> | undefined;
  }[] = [];
  const native = new NativeStore(
    async <T>(command: string, args?: Record<string, unknown>) => {
      calls.push({ command, args });
      return undefined as T;
    },
  );
  const project = setup().project;
  const expected = JSON.stringify({
    current: 'archive',
    previous: 'backup',
    deleted: true,
  });
  await native.remove(project.manifest.projectId, expected);
  expect(calls).toEqual([
    {
      command: 'project_remove',
      args: { id: project.manifest.projectId, expected },
    },
  ]);
  await expect(
    native.remove(
      project.manifest.projectId,
      JSON.stringify({ current: 'archive', previous: null }),
    ),
  ).rejects.toMatchObject({ code: 'conflict' });
  await expect(native.remove('../outside', expected)).rejects.toMatchObject({
    code: 'invalid',
  });
  expect(calls).toHaveLength(1);
  await expect(
    new NativeStore(async () => {
      throw 'conflict';
    }).remove(project.manifest.projectId, expected),
  ).rejects.toMatchObject({ code: 'conflict' });
});
it('browser purge rejects unsafe IDs and non-trashed envelopes before opening IndexedDB', async () => {
  let opened = 0;
  const browser = new IndexedDbStore(() => {
    opened++;
    throw new Error('unavailable');
  });
  const project = setup().project;
  const active = JSON.stringify({ current: 'archive', previous: null });
  await expect(
    browser.remove(project.manifest.projectId, active),
  ).rejects.toMatchObject({ code: 'conflict' });
  await expect(
    browser.remove(
      '../outside',
      JSON.stringify({ ...JSON.parse(active), deleted: true }),
    ),
  ).rejects.toMatchObject({ code: 'invalid' });
  expect(opened).toBe(0);
});

it('prepares coherent trashed details and token for confirmation and rejects active projects', async () => {
  const { repo, project, store } = setup();
  const key = project.manifest.projectId;
  const active = await repo.save(project, null);
  await expect(repo.preparePurge(key)).rejects.toMatchObject({
    code: 'conflict',
  });
  expect(await store.read(key)).toBe(active);
  await expect(repo.preparePurge('../outside')).rejects.toMatchObject({
    code: 'invalid',
  });
  const trashed = await repo.setDeleted(key, active, true);
  const prepared = await repo.preparePurge(key);
  expect(prepared.project.manifest).toMatchObject({
    projectId: key,
    title: 'First',
  });
  expect(prepared.token).toBe(trashed);
  expect(prepared.recovered).toBe(false);
  // A confirmation must not reread/rebind to a newer snapshot on submission.
  const restored = await repo.setDeleted(key, trashed, false);
  project.manifest.title = 'Changed after confirmation opened';
  const changed = await repo.save(project, restored);
  await repo.setDeleted(key, changed, true);
  await expect(repo.purge(key, prepared.token)).rejects.toMatchObject({
    code: 'conflict',
  });
  expect((await repo.preparePurge(key)).project.manifest.title).toBe(
    'Changed after confirmation opened',
  );
});

async function batch(size = 3) {
  const { store, repo } = setup();
  const entries = [];
  for (let i = 0; i < size; i++) {
    const { project } = setup();
    const original = await repo.save(project, null);
    project.manifest.title = 'Before ' + i;
    const expected = await repo.save(project, original);
    project.manifest.title = 'After ' + i;
    entries.push({ project, expected });
  }
  return { store, repo, entries, before: new Map(store.data) };
}

it('saves up to sixteen existing projects and returns revisions in input order', async () => {
  const { repo, entries } = await batch(16);
  entries[0].project.manifest.title = 'Before 0';
  const tokens = await repo.saveBatch(entries);
  expect(tokens).toHaveLength(16);
  expect(tokens[0]).toBe(entries[0].expected);
  await expect(
    repo.saveBatch([...entries, { project: setup().project, expected: '' }]),
  ).rejects.toMatchObject({ code: 'invalid' });
  for (const [i, { project }] of entries.entries()) {
    const id = project.manifest.projectId;
    const current = await repo.open(id);
    expect(current.token).toBe(tokens[i]);
    expect(current.project.manifest.title).toBe(project.manifest.title);
    expect((await repo.open(id, true)).project.manifest.title).toBe(
      i ? 'Before ' + i : 'First',
    );
  }
});

it('rejects invalid batches and stale or trashed targets before the first write', async () => {
  const { repo, store, entries } = await batch();
  const last = entries[2];
  const deleted = await repo.setDeleted(
    last.project.manifest.projectId,
    last.expected,
    true,
  );
  let writes = 0;
  store.write = async () => {
    writes++;
  };
  const unsafe = setup().project;
  unsafe.manifest.projectId = '../outside';
  for (const invalid of [
    [],
    [entries[0], entries[0]],
    [entries[0], { project: unsafe, expected: entries[1].expected }],
  ])
    await expect(repo.saveBatch(invalid)).rejects.toMatchObject({
      code: 'invalid',
    });
  await expect(repo.saveBatch(entries)).rejects.toMatchObject({
    code: 'conflict',
  });
  last.expected = deleted;
  await expect(repo.saveBatch(entries)).rejects.toMatchObject({
    code: 'conflict',
  });
  entries[1].project.manifest.title = '';
  await expect(repo.saveBatch(entries)).rejects.toMatchObject({
    code: 'invalid',
  });
  expect(writes).toBe(0);
});

it('checks permissions before, between and after native writes', async () => {
  const { store, repo, entries, before } = await batch();
  const write = store.write.bind(store);
  for (const limit of [0, 1, entries.length]) {
    let writes = 0;
    store.write = async (id, expected, next) => {
      writes++;
      await write(id, expected, next);
    };
    await expect(
      repo.saveBatch(entries, () => writes < limit),
    ).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(writes).toBe(2 * limit);
    expect(store.data).toEqual(before);
  }
});

it.each(['before', 'after'])(
  'restores exact revisions on a native failure %s file replacement',
  async (when) => {
    const { store, repo, entries, before } = await batch();
    const write = store.write.bind(store);
    store.write = async (id, expected, next) => {
      if (expected === entries[2].expected) {
        if (when === 'after') await write(id, expected, next);
        throw new ProjectError('storage');
      }
      await write(id, expected, next);
    };
    await expect(repo.saveBatch(entries)).rejects.toMatchObject({
      code: 'storage',
    });
    expect(store.data).toEqual(before);
  },
);

it('leaves a competing commit untouched even when it matches the intended value', async () => {
  const { store, repo, entries, before } = await batch();
  const write = store.write.bind(store);
  store.write = async (id, expected, next) => {
    if (expected === entries[1].expected) {
      await write(id, expected, next);
      before.set(id, next);
    }
    await write(id, expected, next);
  };
  await expect(repo.saveBatch(entries)).rejects.toMatchObject({
    code: 'conflict',
  });
  expect(store.data).toEqual(before);
});

it('reports partial rollback while preserving newer writes and restoring other records', async () => {
  const { store, repo, entries, before } = await batch();
  const write = store.write.bind(store);
  store.write = async (id, expected, next) => {
    if (expected === entries[2].expected) {
      const { project, token } = await repo.open(
        entries[1].project.manifest.projectId,
      );
      project.manifest.title = 'Newer edit in another window';
      before.set(project.manifest.projectId, await repo.save(project, token));
      throw new ProjectError('storage');
    }
    await write(id, expected, next);
  };
  await expect(repo.saveBatch(entries)).rejects.toThrow(PartialBatchError);
  expect(store.data).toEqual(before);
});

it('reports an unreadable outcome instead of promising the entire write failed', async () => {
  const { store, repo, entries } = await batch();
  store.write = async () => {
    store.read = async () => {
      throw new ProjectError('storage');
    };
    throw new ProjectError('storage');
  };
  await expect(repo.saveBatch(entries)).rejects.toThrow(PartialBatchError);
});

it('checks both tokens before removing from the source and retains recovery snapshots', async () => {
  const { store, repo, project } = setup();
  const destination = setup().project;
  const from = project.manifest.projectId,
    to = destination.manifest.projectId;
  const before = await repo.save(project, null);
  const target = await repo.save(destination, null);
  project.manifest.title = 'Remaining';
  destination.manifest.title = 'Received';
  await expect(
    repo.saveTransfer(project, before + ' ', destination, target, []),
  ).rejects.toMatchObject({ code: 'conflict' });
  await expect(
    repo.saveTransfer(project, before, destination, target + ' ', []),
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(await store.read(from)).toBe(before);
  expect(await store.read(to)).toBe(target);
  const committed = await repo.saveTransfer(
    project,
    before,
    destination,
    target,
    [],
  );
  expect((await repo.open(to)).token).toBe(committed);
  expect((await repo.open(from)).project.manifest.title).toBe('Remaining');
  for (const key of [from, to])
    expect((await repo.open(key, true)).project.manifest.title).toBe('First');
});

it('uses one native transfer, including both revisions and previous saves', async () => {
  const { repo, project } = setup();
  const destination = setup().project;
  const before = await repo.save(project, null);
  const target = await repo.save(destination, null);
  project.manifest.title = 'Remaining';
  destination.manifest.title = 'Received';
  const calls: unknown[] = [];
  const native = new ProjectRepository(
    new NativeStore(
      async <T>(command: string, args?: Record<string, unknown>) => {
        calls.push({ command, args });
        return undefined as T;
      },
    ),
  );
  const committed = await native.saveTransfer(
    project,
    before,
    destination,
    target,
    [],
  );
  expect(calls).toEqual([
    {
      command: 'project_transfer',
      args: {
        source: {
          id: project.manifest.projectId,
          revision: await sha256(new TextEncoder().encode(before)),
          value: await repo.save(project, before),
        },
        destination: {
          id: destination.manifest.projectId,
          revision: await sha256(new TextEncoder().encode(target)),
          value: committed,
        },
      },
    },
  ]);
  expect(JSON.parse(committed).previous).toBe(JSON.parse(target).current);
});

it.each(['partial', 'lost reply', 'storage', 'conflict'])(
  'reports native transfer failure (%s) without replaying writes',
  async (failure) => {
    const update = { id: crypto.randomUUID(), expected: 'old', value: 'new' };
    let calls = 0;
    const store = new NativeStore(async () => {
      calls++;
      throw failure;
    });
    const result = store.writePair(
      update,
      {
        ...update,
        id: crypto.randomUUID(),
      },
      [],
    );
    if (failure === 'storage' || failure === 'conflict')
      await expect(result).rejects.toMatchObject({ code: failure });
    else await expect(result).rejects.toThrow(PartialTransferError);
    expect(calls).toBe(1);
  },
);

it('reports a partial copy when a single-file store cannot commit the second revision', async () => {
  const { store, repo, project } = setup();
  const destination = setup().project;
  const before = await repo.save(project, null),
    target = await repo.save(destination, null);
  project.manifest.title = 'Remaining';
  destination.manifest.title = 'Received';
  const write = store.write.bind(store);
  store.write = async (id, expected, value) => {
    if (id === project.manifest.projectId) throw new ProjectError('storage');
    await write(id, expected, value);
  };
  await expect(
    repo.saveTransfer(project, before, destination, target, []),
  ).rejects.toThrow(PartialTransferError);
  expect((await repo.open(project.manifest.projectId)).token).toBe(before);
  expect(
    (await repo.open(destination.manifest.projectId)).project.manifest.title,
  ).toBe('Received');
});

it('does not write either record if validation fails or destination storage is full', async () => {
  const { store, repo, project } = setup();
  const destination = setup().project;
  const before = await repo.save(project, null),
    target = await repo.save(destination, null);
  project.manifest.title = 'Remaining';
  destination.manifest.title = '';
  await expect(
    repo.saveTransfer(project, before, destination, target, []),
  ).rejects.toBeInstanceOf(ProjectError);
  destination.manifest.title = 'Received';
  store.fail = true;
  await expect(
    repo.saveTransfer(project, before, destination, target, []),
  ).rejects.toMatchObject({ code: 'storage' });
  expect(await store.read(project.manifest.projectId)).toBe(before);
  expect(await store.read(destination.manifest.projectId)).toBe(target);
});

it.each(['source', 'destination'])(
  'reports an uncertain transfer if the %s sync fails after replacement',
  async (side) => {
    const { store, repo, project } = setup();
    const destination = setup().project;
    const before = await repo.save(project, null),
      target = await repo.save(destination, null);
    project.manifest.title = 'Remaining';
    destination.manifest.title = 'Received';
    const write = store.write.bind(store);
    store.write = async (id, expected, value) => {
      await write(id, expected, value);
      if (id === (side === 'source' ? project : destination).manifest.projectId)
        throw new ProjectError('storage');
    };
    await expect(
      repo.saveTransfer(project, before, destination, target, []),
    ).rejects.toThrow(PartialTransferError);
    expect(
      (await repo.open(destination.manifest.projectId)).project.manifest.title,
    ).toBe('Received');
    expect(
      (await repo.open(project.manifest.projectId, side === 'source')).project
        .manifest.title,
    ).toBe('First');
  },
);

it('empty trash only removes the confirmed deletions and can retry a partial failure', async () => {
  const { repo, store } = setup();
  async function add(name: string) {
    const project = createProject(
      name,
      () => crypto.randomUUID(),
      '2026-10-20T00:00:00.000Z',
    );
    const id = project.manifest.projectId;
    const token = await repo.setDeleted(
      id,
      await repo.save(project, null),
      true,
    );
    return { id, token };
  }
  const a = await add('Trash'),
    b = await add('Restored'),
    c = await add('Deleted again'),
    d = await add('Active'),
    e = await add('Locked file');
  const confirmed = await repo.prepareEmptyTrash(await store.keys());
  const newItem = await add('New');
  await repo.setDeleted(b.id, b.token, false);
  await repo.setDeleted(
    c.id,
    await repo.setDeleted(c.id, c.token, false),
    true,
  );
  const remove = store.remove.bind(store);
  store.remove = async (id, token) => {
    if (id === e.id) throw new ProjectError('storage');
    return remove(id, token);
  };
  const { removed, skipped } = await repo.emptyTrash(confirmed, d.id);
  expect(removed.map((x) => x.id)).toEqual([a.id]);
  expect(skipped.map((x) => x.id)).toEqual([b.id, c.id, d.id, e.id]);
  expect(await store.keys()).toEqual([b.id, c.id, d.id, e.id, newItem.id]);
  store.remove = remove;
  expect(
    (await repo.emptyTrash(skipped, d.id)).removed.map((x) => x.id),
  ).toEqual([e.id]);
  expect(await store.keys()).toEqual([b.id, c.id, d.id, newItem.id]);
  expect(
    (await repo.prepareEmptyTrash(await store.keys(), d.id)).map((x) => x.id),
  ).toEqual([c.id, newItem.id]);
});

function localReceipts() {
  const data = new Map<string, string>();
  const storage = {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    setItem: (key: string, text: string) => {
      data.set(key, text);
    },
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  return { data, storage };
}
it('recovers matching multi-file changes across restart without retaining content and protects later edits', async () => {
  const { store, repo, entries, before } = await batch(4);
  const { storage, data } = localReceipts();
  const receipt = await BatchRecovery.forDirectory(storage, 'library');
  const write = store.write.bind(store);
  let interrupted: Map<string, string> | undefined;
  const seen: number[] = [];
  store.write = async (id, expected, value) => {
    expect(receipt.list()[0]?.completed).toBe(false);
    await write(id, expected, value);
    if (seen.length === 3) interrupted = new Map(store.data);
  };
  await repo.saveBatch(
    entries,
    () => true,
    receipt,
    (done, total) => {
      expect(total).toBe(4);
      seen.push(done);
    },
  );
  store.write = write;
  expect(seen).toEqual([0, 1, 2, 3]);
  const [{ id }] = receipt.list();
  expect(receipt.list()[0].completed).toBe(true);
  expect(JSON.stringify([...data])).not.toMatch(
    /Before|After|library|current|previous/,
  );
  const fresh = await BatchRecovery.forDirectory(storage, 'library');
  expect((await BatchRecovery.forDirectory(storage, 'other')).list()).toEqual(
    [],
  );
  // Recreate a power loss between the third and fourth write.
  for (const [key, value] of data)
    data.set(key, JSON.stringify({ ...JSON.parse(value), completed: false }));
  for (const [key, value] of interrupted!) store.data.set(key, value);
  const snapshot = new Map(data);
  const written = entries.slice(0, 3).map((e) => e.project.manifest.projectId);
  const complete = await fresh.restore(
    repo,
    fresh.list()[0],
    written,
    () => true,
  );
  expect(complete.map((r) => r.project.manifest.title)).toEqual([
    'Before 0',
    'Before 1',
    'Before 2',
  ]);
  expect(
    (await fresh.inspect(repo, id)).every((r) => r.state === 'unchanged'),
  ).toBe(true);
  // Replay the interruption with one intervening save.
  for (const [key, value] of snapshot) data.set(key, value);
  for (const [key, value] of interrupted!) store.data.set(key, value);
  const later = entries[1].project;
  later.manifest.title = 'Manual correction';
  const userToken = await repo.save(
    later,
    store.data.get(later.manifest.projectId)!,
  );
  const statuses = await fresh.inspect(repo, id);
  expect(statuses.map((r) => r.state)).toEqual([
    'available',
    'changed',
    'available',
    'unchanged',
  ]);
  const approved = statuses
    .filter((r) => r.state === 'available')
    .map((r) => r.id);
  const restored = await fresh.restore(
    repo,
    fresh.list()[0],
    approved,
    () => true,
  );
  expect(restored.map((r) => r.project.manifest.title)).toEqual([
    'Before 0',
    'Before 2',
  ]);
  expect(store.data.get(later.manifest.projectId)).toBe(userToken);
  expect(store.data.get(statuses[3].id)).toBe(before.get(statuses[3].id));
  expect((await repo.open(statuses[0].id, true)).project.manifest.title).toBe(
    'After 0',
  );
  expect((await fresh.inspect(repo, id)).map((r) => r.state)).toEqual([
    'unchanged',
    'changed',
    'unchanged',
    'unchanged',
  ]);
  await expect(
    fresh.restore(repo, fresh.list()[0], approved, () => true),
  ).rejects.toMatchObject({ code: 'conflict' });
  fresh.forget(id);
  expect(fresh.list()).toEqual([]);
});
it('rechecks all reviewed revisions before recovery and never replays over a newer file', async () => {
  const { repo, entries, store } = await batch();
  const journal = await BatchRecovery.forDirectory(
    localReceipts().storage,
    'a',
  );
  const tokens = await repo.saveBatch(entries, () => true, journal);
  const [{ id }] = journal.list(),
    reviewed = (await journal.inspect(repo, id)).map((i) => i.id);
  entries[2].project.manifest.title = 'Newer';
  await repo.save(entries[2].project, tokens[2]);
  const current = new Map(store.data);
  await expect(
    journal.restore(repo, journal.list()[0], reviewed, () => true),
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(store.data).toEqual(current);
  await expect(
    journal.restore(repo, journal.list()[0], reviewed.slice(0, 2), () => false),
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(store.data).toEqual(current);
});
it('stops cleanly on cancellation or unavailable recovery metadata before another file changes', async () => {
  const { repo, store, entries, before } = await batch();
  const { storage } = localReceipts();
  const journal = await BatchRecovery.forDirectory(storage, 'a');
  let active = true;
  await expect(
    repo.saveBatch(
      entries,
      () => active,
      journal,
      (i) => {
        if (i === 1) active = false;
      },
    ),
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(store.data).toEqual(before);
  expect(journal.list()).toEqual([]);
  storage.setItem = () => {
    throw new Error('quota');
  };
  await expect(repo.saveBatch(entries, () => true, journal)).rejects.toThrow(
    'quota',
  );
  expect(store.data).toEqual(before);
});
it('binds recovery to the exact reviewed receipt, preserving original legacy JSON and its whitespace', async () => {
  const { readFileSync } = await import('node:fs');
  const legacy =
    readFileSync(
      new URL('../../project/fixtures/legacy-json-v1.json', import.meta.url),
      'utf8',
    ) + '\n';
  const original = await parseProject(legacy);
  const { repo, store } = setup(),
    { storage, data } = localReceipts();
  const id = original.manifest.projectId;
  const expected = JSON.stringify({ current: legacy, previous: null });
  store.data.set(id, expected);
  original.manifest.title = 'Changed';
  const journal = await BatchRecovery.forDirectory(storage, 'a');
  const [committed] = await repo.saveBatch(
    [{ project: original, expected }],
    () => true,
    journal,
  );
  const [receipt] = journal.list(),
    [[key, raw]] = data;
  data.set(key, JSON.stringify({ ...receipt, time: receipt.time + 1 }));
  await expect(
    journal.restore(repo, receipt, [id], () => true),
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(store.data.get(id)).toBe(committed);
  data.set(key, raw);
  await journal.restore(repo, receipt, [id], () => true);
  expect(JSON.parse(store.data.get(id)!).current).toBe(legacy);
  expect((await journal.inspect(repo, receipt.id))[0].state).toBe('unchanged');
});
it('exposes an interrupted recovery, resumes remaining files and forgets purged IDs', async () => {
  const { store, repo, entries } = await batch();
  const { storage, data } = localReceipts();
  const journal = await BatchRecovery.forDirectory(storage, 'a');
  await repo.saveBatch(entries, () => true, journal);
  const [receipt] = journal.list(),
    ids = receipt.targets.map((item) => item.id);
  const write = store.write.bind(store);
  let count = 0;
  store.write = async (...args) => {
    if (++count >= 2) throw new ProjectError('storage');
    return write(...args);
  };
  await expect(journal.restore(repo, receipt, ids, () => true)).rejects.toThrow(
    PartialBatchError,
  );
  const [interrupted] = journal.list();
  expect(interrupted.completed).toBe(false);
  expect(
    (await journal.inspect(repo, receipt.id)).map((row) => row.state),
  ).toEqual(['unchanged', 'available', 'available']);
  store.write = write;
  await journal.restore(repo, interrupted, ids.slice(1), () => true);
  expect(journal.list()[0].completed).toBe(true);
  journal.purge(ids.slice(1));
  expect(journal.list()[0].targets).toHaveLength(1);
  expect(JSON.stringify([...data])).not.toContain(ids[1]);
  journal.purge(ids);
  expect(data.size).toBe(0);
});

it('stops a desktop move before native writes when the local profile contains a draft', async () => {
  const update = { id: crypto.randomUUID(), expected: 'old', value: 'new' };
  const page = crypto.randomUUID();
  const check = vi
    .spyOn(IndexedDbStore.prototype, 'prepareTransferDrafts')
    .mockRejectedValue(new PendingTransferDraftError());
  let invoked = false;
  try {
    const store = new NativeStore(async () => {
      invoked = true;
      throw new Error('unexpected write');
    });
    await expect(
      store.writePair(update, { ...update, id: crypto.randomUUID() }, [page]),
    ).rejects.toThrow(PendingTransferDraftError);
    expect(check).toHaveBeenCalledWith(update.id, [page]);
    expect(invoked).toBe(false);
  } finally {
    check.mockRestore();
  }
});

it.each([
  ['storage', 'original', true],
  ['conflict', 'original', true],
  ['conflict', 'newer', false],
  ['invalid', null, false],
  ['storage', 'unreadable', false],
  ['partial', 'original', false],
  ['lost reply', 'original', false],
] as const)(
  'handles draft protection after a %s transfer failure with source %s',
  async (failure, current, released) => {
    const update = {
      id: crypto.randomUUID(),
      expected: 'original',
      value: 'remaining',
    };
    const finish = vi.fn(async () => {});
    const check = vi
      .spyOn(IndexedDbStore.prototype, 'prepareTransferDrafts')
      .mockResolvedValue(finish);
    const calls: string[] = [];
    try {
      const store = new NativeStore(
        async <T>(command: string, args?: Record<string, unknown>) => {
          calls.push(command);
          if (command === 'project_transfer') throw failure;
          if (
            command !== 'project_read' ||
            args?.id !== update.id ||
            current === 'unreadable'
          )
            throw 'storage';
          return current as T;
        },
      );
      const result = store.writePair(
        update,
        { ...update, id: crypto.randomUUID() },
        [crypto.randomUUID()],
      );
      if (failure === 'partial' || failure === 'lost reply') {
        await expect(result).rejects.toThrow(PartialTransferError);
        expect(calls).toEqual(['project_transfer']);
      } else {
        await expect(result).rejects.toMatchObject({ code: failure });
        expect(calls).toEqual(['project_transfer', 'project_read']);
      }
      expect(finish).toHaveBeenCalledExactlyOnceWith(
        released ? 'release' : 'keep',
      );
    } finally {
      check.mockRestore();
    }
  },
);

it('keeps the result of a committed move if draft marker cleanup fails', async () => {
  const update = {
    id: crypto.randomUUID(),
    expected: 'old',
    value: 'remaining',
  };
  const finish = vi.fn(async () => {
    throw new ProjectError('storage');
  });
  const check = vi
    .spyOn(IndexedDbStore.prototype, 'prepareTransferDrafts')
    .mockResolvedValue(finish);
  const calls: string[] = [];
  try {
    const store = new NativeStore(async <T>(command: string) => {
      calls.push(command);
      return undefined as T;
    });
    await store.writePair(update, { ...update, id: crypto.randomUUID() }, [
      crypto.randomUUID(),
    ]);
    expect(finish).toHaveBeenCalledExactlyOnceWith('keep');
    expect(calls).toEqual(['project_transfer']);
  } finally {
    check.mockRestore();
  }
});
