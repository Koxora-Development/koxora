import { draftIndex, type DraftCursor } from './draft-order';
export type { DraftCursor } from './draft-order';
import type { BatchRecovery } from './batch-recovery';
export * from './batch-recovery';
import {
  isId,
  parseProject,
  ProjectError,
  serializeProject,
  sha256,
  type Project,
} from '@koxora/project';
export interface SnapshotUpdate {
  id: string;
  expected: string;
  value: string;
}
export class PartialTransferError extends Error {}
export class PendingTransferDraftError extends Error {}
/** At least one file may differ from its pre-batch revision. Reload before retrying. */
export class PartialBatchError extends Error {}
export interface SnapshotStore {
  /** Check every revision and the final permission guard in one transaction. */
  writeBatch?(
    updates: readonly SnapshotUpdate[],
    canCommit: () => boolean,
  ): Promise<void>;
  /** Validate both revisions under a transaction or joint writer locks. */
  writePair?(
    source: SnapshotUpdate,
    destination: SnapshotUpdate,
    movingPages: readonly string[],
  ): Promise<void>;
  keys(): Promise<string[]>;
  read(id: string): Promise<string | null>;
  readPrevious?(id: string): Promise<string | null>;
  /** Atomically remove a matching trashed record and all of its recovery data. */
  remove?(id: string, expected: string): Promise<void>;
  /** Atomic compare-and-swap. A rejected write must retain the last committed value. */
  write(id: string, expected: string | null, value: string): Promise<void>;
}
interface RecordData {
  current: string;
  previous: string | null;
  recoverySource?: string;
  deleted?: boolean;
}
export interface ProjectSummary {
  id: string;
  title: string | null;
  updatedAt?: string;
  documents?: number;
  pages?: number;
}
export interface TrashSnapshot {
  id: string;
  title: string;
  revision: string;
}
export interface OpenProject {
  project: Project;
  token: string;
  recovered: boolean;
}
function envelope(raw: string): RecordData {
  try {
    const data = JSON.parse(raw) as RecordData;
    if (
      !data ||
      typeof data.current !== 'string' ||
      (data.previous !== null && typeof data.previous !== 'string') ||
      (data.recoverySource !== undefined &&
        typeof data.recoverySource !== 'string') ||
      (data.deleted !== undefined && typeof data.deleted !== 'boolean')
    )
      throw new Error();
    return data;
  } catch {
    throw new ProjectError('invalid');
  }
}
function purgeable(id: string, expected: string): void {
  if (!isId(id)) throw new ProjectError('invalid');
  if (envelope(expected).deleted !== true) throw new ProjectError('conflict');
}
function validBatch(entries: readonly { id: string; expected: string }[]) {
  return (
    entries.length > 0 &&
    entries.length <= 16 &&
    entries.every(
      ({ id, expected }) => isId(id) && typeof expected === 'string',
    ) &&
    new Set(entries.map(({ id }) => id)).size === entries.length
  );
}
export class ProjectRepository {
  constructor(private readonly store: SnapshotStore) {}
  async list(deleted = false): Promise<ProjectSummary[]> {
    const keys = await this.store.keys();
    const items: ProjectSummary[] = [];
    // A project can contain large embedded assets. Bound list discovery to one
    // decoded archive at a time rather than multiplying peak memory by count.
    for (const id of keys) {
      try {
        const raw = await this.store.read(id);
        if (raw === null) continue;
        if ((envelope(raw).deleted === true) !== deleted) continue;
        const { project } = await this.open(id, false, deleted);
        items.push({
          id,
          title: project.manifest.title,
          updatedAt: project.manifest.updatedAt,
          documents: project.documents.length,
          pages: project.documents.reduce(
            (count, doc) => count + doc.pages.length,
            0,
          ),
        });
      } catch (error) {
        if (
          error instanceof ProjectError &&
          [
            'invalid',
            'integrity',
            'unsupported',
            'tooLarge',
            'storage',
            'missing',
          ].includes(error.code)
        ) {
          if (!deleted) items.push({ id, title: null });
        } else throw error;
      }
    }
    return items;
  }
  async open(
    id: string,
    previous = false,
    includeDeleted = false,
  ): Promise<OpenProject> {
    const raw = await this.store.read(id);
    if (raw === null) throw new ProjectError('missing');
    let project: Project;
    let removed = false;
    try {
      const data = envelope(raw);
      removed = data.deleted === true && !includeDeleted;
      if (removed) throw new ProjectError('missing');
      const text = previous ? data.previous : data.current;
      if (text === null) throw new ProjectError('missing');
      project = await parseProject(text);
    } catch (error) {
      if (removed || !previous || !this.store.readPrevious) throw error;
      const backup = await this.store.readPrevious(id);
      if (backup === null) throw error;
      project = await parseProject(envelope(backup).current);
    }
    if (project.manifest.projectId !== id) throw new ProjectError('invalid');
    return { project, token: raw, recovered: previous };
  }
  private async revision(
    project: Project,
    expected: string | null,
  ): Promise<string> {
    const current = await serializeProject(project);
    // Retain the prior bytes when the user explicitly restores a previous save.
    let previous: string | null = null;
    let recoverySource: string | undefined;
    if (expected !== null) {
      let old: RecordData;
      try {
        old = envelope(expected);
      } catch {
        old = { current: '', previous: null, recoverySource: expected };
      }
      if (old.deleted) throw new ProjectError('conflict');
      recoverySource = old.recoverySource;
      if (old.current === current) return expected;
      // Preserve even an unsupported or corrupt head byte-for-byte. Recovery is
      // explicit; parsing the backup here would silently discard future data.
      previous = old.current || null;
    }
    return JSON.stringify({
      current,
      previous,
      ...(recoverySource === undefined ? {} : { recoverySource }),
    });
  }
  async save(
    project: Project,
    expected: string | null,
    canCommit?: () => boolean,
  ): Promise<string> {
    const next = await this.revision(project, expected);
    if (canCommit && !canCommit()) throw new ProjectError('conflict');
    await this.store.write(project.manifest.projectId, expected, next);
    return next;
  }
  /** Edit existing projects only. Return committed revisions in request order. */
  async saveBatch(
    entries: readonly { project: Project; expected: string }[],
    canCommit: () => boolean = () => true,
    recovery?: BatchRecovery,
    progress?: (done: number, total: number) => void,
  ): Promise<string[]> {
    const targets = entries.map(({ project, expected }) => ({
      id: project.manifest.projectId,
      project,
      expected,
    }));
    if (!validBatch(targets)) throw new ProjectError('invalid');
    const updates: SnapshotUpdate[] = [];
    for (const { id, project, expected } of targets) {
      const value = await this.revision(project, expected);
      if (project.manifest.projectId !== id) throw new ProjectError('conflict');
      updates.push({ id, expected, value });
    }
    if (!canCommit()) throw new ProjectError('conflict');
    if (this.store.writeBatch) await this.store.writeBatch(updates, canCommit);
    else await this.writeFiles(updates, canCommit, recovery, progress);
    return updates.map(({ value }) => value);
  }
  /** Swap exact serialized heads after validating all previous generations.
   * In particular, retain legacy JSON bytes until the next ordinary edit. */
  async restorePreviousBatch(
    entries: readonly { id: string; expected: string }[],
    canCommit: () => boolean,
  ) {
    const targets = entries.map(({ id, expected }) => ({ id, expected }));
    if (!validBatch(targets)) throw new ProjectError('invalid');
    const updates: SnapshotUpdate[] = [],
      restored: { project: Project; token: string }[] = [];
    for (const { id, expected } of targets) {
      const record = envelope(expected);
      if (record.deleted || !record.previous)
        throw new ProjectError('conflict');
      const project = await parseProject(record.previous);
      if (project.manifest.projectId !== id) throw new ProjectError('invalid');
      const value = JSON.stringify({
        ...record,
        current: record.previous,
        previous: record.current,
      });
      updates.push({ id, expected, value });
      restored.push({ project, token: value });
    }
    if (!canCommit()) throw new ProjectError('conflict');
    if (this.store.writeBatch) await this.store.writeBatch(updates, canCommit);
    else await this.writeFiles(updates, canCommit);
    return restored;
  }
  private async writeFiles(
    updates: readonly SnapshotUpdate[],
    canCommit: () => boolean,
    recovery?: BatchRecovery,
    progress?: (done: number, total: number) => void,
  ): Promise<void> {
    for (const { id, expected } of updates)
      await this.checkRevision(id, expected);
    const finish = await recovery?.prepare(updates);
    let completed = 0;
    const written: SnapshotUpdate[] = [];
    try {
      for (const update of updates) {
        const { id, expected, value } = update;
        progress?.(completed++, updates.length);
        if (!canCommit()) throw new ProjectError('conflict');
        if (value === expected) continue;
        try {
          await this.store.write(id, expected, value);
        } catch (error) {
          // A sync error can occur after the native file was replaced. A CAS
          // conflict, however, always belongs to another writer.
          if (error instanceof ProjectError && error.code === 'conflict')
            throw error;
          const current = await this.store.read(id).catch(() => null);
          if (current === value) written.push(update);
          else if (current !== expected) throw new PartialBatchError();
          throw error;
        }
        written.push(update);
      }
      for (const { id, value } of updates) await this.checkRevision(id, value);
      if (!canCommit()) throw new ProjectError('conflict');
      finish?.('saved');
    } catch (error) {
      // Restore exact envelopes, including previous saves. A later write by
      // another window must survive even if it prevents a complete rollback.
      let partial = false;
      for (const { id, expected, value } of written.reverse()) {
        try {
          await this.store.write(id, value, expected);
        } catch {
          partial = true;
        }
      }
      if (partial) throw new PartialBatchError();
      if (!(error instanceof PartialBatchError)) finish?.('rolledBack');
      throw error;
    }
  }
  async saveTransfer(
    source: Project,
    sourceToken: string,
    destination: Project,
    destinationToken: string,
    movingPages: readonly string[],
  ): Promise<string> {
    const from = source.manifest.projectId;
    const to = destination.manifest.projectId;
    if (from === to) throw new ProjectError('invalid');
    // Validate and serialize both complete archives before the first write.
    const remaining = await this.revision(source, sourceToken);
    const received = await this.revision(destination, destinationToken);
    if (this.store.writePair) {
      await this.store.writePair(
        { id: from, expected: sourceToken, value: remaining },
        { id: to, expected: destinationToken, value: received },
        movingPages,
      );
    } else {
      // A file replacement can succeed before directory sync reports an
      // error. Check which revision survived before claiming a failed save.
      if ((await this.store.read(from)) !== sourceToken)
        throw new ProjectError('conflict');
      try {
        await this.store.write(to, destinationToken, received);
      } catch (error) {
        if (error instanceof ProjectError && error.code === 'conflict')
          throw error;
        if ((await this.store.read(to).catch(() => null)) === destinationToken)
          throw error;
        throw new PartialTransferError();
      }
      try {
        if ((await this.store.read(to)) !== received)
          throw new ProjectError('conflict');
        await this.store.write(from, sourceToken, remaining);
      } catch {
        throw new PartialTransferError();
      }
    }
    return received;
  }
  /** Bind a destructive confirmation's project details to one exact trashed snapshot. */
  async preparePurge(id: string): Promise<OpenProject> {
    if (!isId(id)) throw new ProjectError('invalid');
    const opened = await this.open(id, false, true);
    purgeable(id, opened.token);
    return opened;
  }
  /** Retain compact revision fingerprints so emptying Trash never holds all archives in memory. */
  async prepareEmptyTrash(
    ids: readonly string[],
    active?: string,
  ): Promise<TrashSnapshot[]> {
    const confirmed: TrashSnapshot[] = [];
    for (const id of new Set(ids)) {
      if (id === active) continue;
      try {
        const { project, token } = await this.preparePurge(id);
        confirmed.push({
          id,
          title: project.manifest.title,
          revision: await sha256(new TextEncoder().encode(token)),
        });
      } catch (error) {
        if (
          error instanceof ProjectError &&
          ['conflict', 'missing'].includes(error.code)
        )
          continue;
        throw error;
      }
    }
    return confirmed;
  }

  async emptyTrash(confirmed: readonly TrashSnapshot[], active?: string) {
    const removed: TrashSnapshot[] = [],
      skipped: TrashSnapshot[] = [];
    for (const item of confirmed) {
      try {
        if (item.id === active || !isId(item.id))
          throw new ProjectError('conflict');
        const expected = await this.store.read(item.id);
        if (
          !expected ||
          (await sha256(new TextEncoder().encode(expected))) !== item.revision
        )
          throw new ProjectError('conflict');
        // The atomic remove rechecks this exact record, including the recovery slots.
        await this.purge(item.id, expected);
        removed.push(item);
      } catch {
        skipped.push(item);
      }
    }
    return { removed, skipped };
  }

  async checkRevision(id: string, token: string | null) {
    if (!isId(id) || (await this.store.read(id)) !== token)
      throw new ProjectError('conflict');
  }

  /** Irreversibly remove only an already-trashed, unchanged local record. */
  async purge(id: string, expected: string): Promise<void> {
    purgeable(id, expected);
    if (!this.store.remove) throw new ProjectError('storage');
    await this.store.remove(id, expected);
  }
  /** Reversible local deletion retains both snapshots and assets. CAS prevents erasing another session's changes. */
  async setDeleted(
    id: string,
    expected: string,
    deleted: boolean,
  ): Promise<string> {
    if (!isId(id)) throw new ProjectError('invalid');
    // Distinguish restore → delete from the original deletion even if no bytes changed.
    const next = JSON.stringify({
      ...envelope(expected),
      deleted,
      trashRevision: crypto.randomUUID(),
    });
    await this.store.write(id, expected, next);
    return next;
  }
}
class IndexedDbRecords {
  constructor(
    private readonly databaseName: string,
    private readonly storeName: string,
    private readonly factory: () => IDBFactory,
  ) {}

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      let request: IDBOpenDBRequest;
      let blocked = false;
      try {
        request = this.factory().open(this.databaseName, 1);
      } catch {
        reject(new ProjectError('storage'));
        return;
      }
      request.onupgradeneeded = () =>
        request.result.createObjectStore(this.storeName);
      request.onerror = () => reject(new ProjectError('storage'));
      request.onblocked = () => {
        blocked = true;
        reject(new ProjectError('storage'));
      };
      request.onsuccess = () => {
        if (blocked) {
          request.result.close();
          return;
        }
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
    });
  }
  protected async transaction<T>(
    mode: IDBTransactionMode,
    action: (
      store: IDBObjectStore,
      result: (value: T) => void,
      conflict: (reason?: Error) => void,
    ) => void,
  ): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      let value: T;
      let failure: Error | undefined;
      let tx: IDBTransaction;
      try {
        tx = db.transaction(this.storeName, mode);
        tx.oncomplete = () => {
          db.close();
          resolve(value);
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          reject(failure ?? new ProjectError('storage'));
        };
        action(
          tx.objectStore(this.storeName),
          (next) => {
            value = next;
          },
          (reason) => {
            failure = reason ?? new ProjectError('conflict');
            tx.abort();
          },
        );
      } catch {
        db.close();
        reject(new ProjectError('storage'));
      }
    });
  }
  keys() {
    return this.transaction<string[]>('readonly', (store, done) => {
      const request = store.getAllKeys();
      request.onsuccess = () => done(request.result.filter(isId));
    });
  }
  read(id: string) {
    return this.transaction<string | null>('readonly', (store, done) => {
      const request = store.get(id);
      request.onsuccess = () =>
        done(request.result === undefined ? null : request.result);
    });
  }
  protected async removeMatching(
    id: string,
    expected: string,
    removeDrafts = false,
  ): Promise<void> {
    await this.transaction<void>('readwrite', (store, done, conflict) => {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result !== expected) {
          conflict();
          return;
        }
        try {
          store.delete(id);
          if (removeDrafts) clearDrafts(store, id);
          done(undefined);
        } catch {
          store.transaction.abort();
        }
      };
    });
  }
  write(id: string, expected: string | null, value: string) {
    if (!isId(id)) return Promise.reject(new ProjectError('invalid'));
    return this.transaction<void>('readwrite', (store, done, conflict) => {
      const request = store.get(id);
      request.onsuccess = () => {
        if ((request.result ?? null) !== expected) {
          conflict();
          return;
        }
        try {
          store.put(value, id);
          done(undefined);
        } catch {
          store.transaction.abort();
        }
      };
    });
  }
}

// Array keys sort separately from the UUID strings used by every released
// project reader. No database upgrade or project format change is necessary.
function draftRange(project: string, page?: string) {
  const prefix = page ? ['draft-v1', project, page] : ['draft-v1', project];
  return IDBKeyRange.bound(prefix, [...prefix, []], false, true);
}

// Drafts belong to the source project. Moving a page with a pending draft
// would leave the text behind and make it unreachable in the destination.
function prepareMovingPages(
  store: IDBObjectStore,
  project: string,
  pages: readonly string[],
  abort: (reason: Error) => void,
  attempt?: string,
) {
  const now = Date.now();
  for (const page of pages) {
    const request = store.getKey(draftRange(project, page));
    request.onsuccess = () => {
      if (request.result !== undefined) abort(new PendingTransferDraftError());
    };
    // Windows that opened this page before the move must not create new
    // drafts under its old project. An aborted transaction rolls this back.
    const key = ['draft-move-v1', project, page];
    // Desktop attempts can overlap and settle in either order. The extra
    // key parts keep their reservations independent, even in one clock tick.
    store.put(now, attempt ? [...key, now, attempt] : key);
  }
  return now;
}

function clearDrafts(store: IDBObjectStore, project: string) {
  store.delete(draftRange(project));
  const moves = ['draft-move-v1', project];
  store.delete(IDBKeyRange.bound(moves, [...moves, []], false, true));
  // Retain only the purge time to reject late input from an older tab.
  store.put(Date.now(), ['draft-purge-v1', project]);
}

export interface DraftRecord {
  id: string;
  value: string;
}

export class IndexedDbStore extends IndexedDbRecords implements SnapshotStore {
  constructor(factory: () => IDBFactory = () => indexedDB) {
    super('koxora-projects', 'projects', factory);
  }

  // Read only the keys for this page and the chosen text in one snapshot.
  // Never bring all the (potentially multi-megabyte) draft texts into memory.
  readDraft<T>(
    project: string,
    page: string,
    decode: (record: DraftRecord) => T,
    from?: DraftCursor,
  ) {
    return this.transaction<{
      record: DraftRecord;
      draft: T;
      position: number;
      count: number;
      cursor: DraftCursor;
      skipped: boolean;
    } | null>('readonly', (store, done) => {
      const keys = store.getAllKeys(draftRange(project, page));
      keys.onsuccess = () => {
        if (!keys.result.length) return done(null);
        const ids: string[] = [];
        const unreadable: string[] = [];
        for (const key of keys.result) {
          if (
            !Array.isArray(key) ||
            key.length !== 4 ||
            typeof key[3] !== 'string'
          )
            continue;
          if (from?.unreadable?.includes(key[3])) unreadable.push(key[3]);
          else ids.push(key[3]);
        }
        ids.reverse();
        let failures = 0;
        function read() {
          if (!ids.length) return store.transaction.abort();
          const index = draftIndex(ids, from);
          const id = ids[index];
          const request = store.get(['draft-v1', project, page, id]);
          request.onsuccess = () => {
            try {
              if (typeof request.result !== 'string') throw new Error();
              const record = { id, value: request.result };
              done({
                record,
                draft: decode(record),
                position: index + 1,
                count: ids.length,
                cursor: { id, direction: 'current', unreadable },
                skipped: ids.length !== keys.result.length,
              });
            } catch {
              // Skip damaged copies without deleting them. Each edit creates
              // a fresh key, so a replacement remains eligible for review.
              if (++failures >= 8) return store.transaction.abort();
              unreadable.push(id);
              ids.splice(index, 1);
              read();
            }
          };
        }
        read();
      };
    });
  }

  // Move the reviewed version to the front of the time-ordered range in
  // one transaction. Other windows can only replace the version they saw.
  changeDraft(
    project: string,
    page: string,
    expected: DraftRecord | null,
    value: string | null,
    opened: number,
  ) {
    return this.transaction<DraftRecord | null>(
      'readwrite',
      (store, done, conflict) => {
        const key = ['draft-move-v1', project, page];
        const moved = store.get(key);
        const pending = store.getKey(
          IDBKeyRange.bound([...key, opened], [...key, []]),
        );
        const deleted = store.get(['draft-purge-v1', project]);
        deleted.onsuccess = () => {
          if (
            pending.result !== undefined ||
            moved.result >= opened ||
            deleted.result >= opened
          )
            return conflict();
          if (!expected) return write();
          const key = ['draft-v1', project, page, expected.id];
          const request = store.get(key);
          request.onsuccess = () => {
            if (request.result !== expected.value) return conflict();
            store.delete(key);
            write();
          };
        };
        function write() {
          if (value === null) return done(null);
          const id = new Date().toISOString() + '/' + crypto.randomUUID();
          store.add(value, ['draft-v1', project, page, id]);
          done({ id, value });
        }
      },
    );
  }

  forgetDrafts(project: string) {
    return this.transaction<void>('readwrite', (store) => {
      clearDrafts(store, project);
    });
  }

  async prepareTransferDrafts(project: string, pages: readonly string[]) {
    const attempt = crypto.randomUUID();
    const time = await this.transaction<number>(
      'readwrite',
      (store, done, abort) => {
        done(prepareMovingPages(store, project, pages, abort, attempt));
      },
    );
    return (protection: 'keep' | 'release') =>
      this.transaction<void>('readwrite', (store) => {
        for (const page of pages) {
          const key = ['draft-move-v1', project, page];
          const reservation = [...key, time, attempt];
          if (protection === 'keep') {
            const active = store.getKey(reservation);
            const prior = store.get(key);
            prior.onsuccess = () => {
              // A concurrent purge also removes pending reservations.
              if (active.result !== undefined)
                store.put(Math.max(time, prior.result ?? 0), key);
            };
          }
          store.delete(reservation);
        }
      });
  }

  writePair(
    source: SnapshotUpdate,
    destination: SnapshotUpdate,
    movingPages: readonly string[],
  ) {
    return this.writeBatch([destination, source], undefined, {
      project: source.id,
      pages: movingPages,
    });
  }

  writeBatch(
    updates: readonly SnapshotUpdate[],
    canCommit: () => boolean = () => true,
    transfer?: { project: string; pages: readonly string[] },
  ) {
    if (!validBatch(updates))
      return Promise.reject(new ProjectError('invalid'));
    return this.transaction<void>('readwrite', (store, done, conflict) => {
      // IndexedDB processes these requests before the two revision reads
      // and writes, without allowing another tab to insert a draft between them.
      if (transfer)
        prepareMovingPages(store, transfer.project, transfer.pages, conflict);
      let remaining = updates.length;
      for (const { id, expected } of updates) {
        const request = store.get(id);
        request.onsuccess = () => {
          if (request.result !== expected) return conflict();
          if (--remaining) return;
          try {
            if (!canCommit()) return conflict();
            for (const update of updates) store.put(update.value, update.id);
            done(undefined);
          } catch {
            store.transaction.abort();
          }
        };
      }
    });
  }
  async remove(id: string, expected: string): Promise<void> {
    purgeable(id, expected);
    await this.removeMatching(id, expected, true);
  }
}

type LocalTemplateStore = Required<
  Pick<SnapshotStore, 'keys' | 'read' | 'write' | 'remove'>
>;

class IndexedDbTemplateStore
  extends IndexedDbRecords
  implements LocalTemplateStore
{
  constructor() {
    super('koxora-local-templates', 'templates', () => indexedDB);
  }

  remove(id: string, expected: string): Promise<void> {
    return this.removeMatching(id, expected);
  }
}

export interface LocalTemplateSummary {
  id: string;
  title: string;
  updatedAt: string;
  documents: number;
  pages: number;
  marketplace?: MarketplaceTemplateSource;
  /** Only older libraries lack both an explicit local marker and an origin. */
  legacy?: true;
}

export interface MarketplaceTemplateSource {
  revision?: number;
  /** Publisher, catalog item and language, independent of title or filename. */
  key: string;
  /** SHA-256 of the verified download, before creating the local copy. */
  sha256: string;
}

function validTemplateSource(value: MarketplaceTemplateSource) {
  return (
    typeof value?.key === 'string' &&
    (value.revision === undefined ||
      (Number.isSafeInteger(value.revision) &&
        value.revision > 0 &&
        value.revision <= 999999)) &&
    value.key.length <= 114 &&
    value.key.length - value.key.lastIndexOf('/') <= 33 &&
    /^[a-z][a-z0-9-]{0,39}\/[a-z][a-z0-9-]{0,39}\/[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(
      value.key,
    ) &&
    typeof value.sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(value.sha256)
  );
}

export function marketplaceTemplateStatus(
  templates: LocalTemplateSummary[],
  source: MarketplaceTemplateSource,
) {
  let update = false;
  for (const { marketplace } of templates) {
    if (marketplace?.key !== source.key) continue;
    if (marketplace.sha256 === source.sha256) return 'saved';
    update = true;
  }
  return update ? 'update' : 'new';
}

// A UUIDv8 derived from this version gives every tab the same insert-only
// key. It is local to the template library. New projects still get fresh IDs.
async function marketplaceTemplateId(source: MarketplaceTemplateSource) {
  const hash = await sha256(
    new TextEncoder().encode(
      'koxora.template.v1/' + source.key + '/' + source.sha256,
    ),
  );
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '8' + hash.slice(13, 16),
    '8' + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join('-');
}

interface LocalTemplateRecord {
  summary: LocalTemplateSummary;
  snapshot: string;
  /** Explicitly local saves never acquire a Marketplace origin. */
  local?: boolean;
}

function templateRecord(raw: string, id: string): LocalTemplateRecord | null {
  let data: Partial<LocalTemplateRecord> | null;
  try {
    data = JSON.parse(raw) as Partial<LocalTemplateRecord> | null;
  } catch {
    return null;
  }
  const summary = data?.summary;
  if (
    typeof data?.snapshot !== 'string' ||
    !summary ||
    summary.id !== id ||
    typeof summary.title !== 'string' ||
    !summary.title.trim() ||
    summary.title.length > 4096 ||
    typeof summary.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(summary.updatedAt)) ||
    !Number.isSafeInteger(summary.documents) ||
    !Number.isSafeInteger(summary.pages) ||
    summary.documents < 1 ||
    summary.pages < summary.documents
  )
    return null;
  if (
    data.local ||
    (summary.marketplace && !validTemplateSource(summary.marketplace))
  )
    delete summary.marketplace;
  return { summary, snapshot: data.snapshot, local: data.local };
}

function templateSummary(project: Project): LocalTemplateSummary {
  return {
    id: project.manifest.projectId,
    title: project.manifest.title,
    updatedAt: project.manifest.updatedAt,
    documents: project.documents.length,
    pages: project.documents.reduce(
      (count, doc) => count + doc.pages.length,
      0,
    ),
  };
}

export class LocalTemplateRepository {
  constructor(
    private readonly store: LocalTemplateStore = new IndexedDbTemplateStore(),
  ) {}

  async list(): Promise<LocalTemplateSummary[]> {
    const items: LocalTemplateSummary[] = [];
    for (const id of await this.store.keys()) {
      const raw = await this.store.read(id);
      if (raw === null) continue;
      // Read the summary without decoding embedded project assets.
      const record = templateRecord(raw, id);
      if (record)
        items.push(
          record.local || record.summary.marketplace
            ? record.summary
            : { ...record.summary, legacy: true },
        );
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async save(project: Project): Promise<LocalTemplateSummary> {
    const summary = templateSummary(project);
    const snapshot = await serializeProject(project);
    await this.store.write(
      summary.id,
      null,
      JSON.stringify({ summary, snapshot, local: true }),
    );
    return summary;
  }

  /** Returns false if this exact version was already present. The caller
   * supplies the ordinary workbook copier so self-links follow the local ID. */
  async saveMarketplace(
    source: MarketplaceTemplateSource,
    copy: (id: string, timestamp: string) => Project,
    library?: LocalTemplateSummary[],
  ): Promise<boolean> {
    if (!validTemplateSource(source)) throw new ProjectError('invalid');
    const marketplace = {
      key: source.key,
      sha256: source.sha256,
      ...(source.revision && { revision: source.revision }),
    };
    const id = await marketplaceTemplateId(marketplace);
    const project = copy(id, new Date().toISOString());
    if (project.manifest.projectId !== id) throw new ProjectError('invalid');
    const summary = { ...templateSummary(project), marketplace };
    const candidateForCopy = (item: LocalTemplateSummary) =>
      item.title === summary.title &&
      item.documents === summary.documents &&
      item.pages === summary.pages;
    // Narrow the already loaded list before reading legacy archives.
    // Recheck each candidate, holding only one record at a time.
    for (const candidate of library ?? (await this.list())) {
      if (
        candidate.legacy
          ? !candidateForCopy(candidate)
          : candidate.marketplace?.key !== marketplace.key ||
            candidate.marketplace.sha256 !== marketplace.sha256
      )
        continue;
      const key = candidate.id;
      const raw = await this.store.read(key);
      if (raw === null) continue;
      const prior = templateRecord(raw, key);
      if (!prior || prior.local) continue;
      const item = prior.summary;
      if (item.marketplace) {
        if (marketplaceTemplateStatus([item], marketplace) === 'saved')
          return false;
        continue;
      }
      if (!candidateForCopy(item)) continue;
      // Older Studio versions replaced the project ID and timestamps.
      // Replay those changes and compare the entire native snapshot.
      let expected: string;
      try {
        expected = await serializeProject(copy(key, item.updatedAt));
      } catch (error) {
        // A legacy ID or timestamp may not be valid for this workbook.
        if (error instanceof ProjectError) continue;
        throw error;
      }
      if (expected !== prior.snapshot) continue;
      await this.writeMarketplace(
        key,
        raw,
        JSON.stringify({
          ...JSON.parse(raw),
          summary: { ...item, marketplace },
        }),
        marketplace,
      );
      return false;
    }
    const snapshot = await serializeProject(project);
    return this.writeMarketplace(
      id,
      null,
      JSON.stringify({ summary, snapshot }),
      marketplace,
    );
  }

  private async writeMarketplace(
    id: string,
    expected: string | null,
    next: string,
    source: MarketplaceTemplateSource,
  ) {
    try {
      await this.store.write(id, expected, next);
      return true;
    } catch (error) {
      if (!(error instanceof ProjectError) || error.code !== 'conflict')
        throw error;
      const raw = await this.store.read(id);
      const stored = raw && templateRecord(raw, id);
      if (
        stored &&
        marketplaceTemplateStatus([stored.summary], source) === 'saved'
      )
        return false;
      throw error;
    }
  }

  async open(id: string): Promise<Project> {
    if (!isId(id)) throw new ProjectError('invalid');
    const raw = await this.store.read(id);
    if (raw === null) throw new ProjectError('missing');
    const record = templateRecord(raw, id);
    if (!record) throw new ProjectError('invalid');
    const project = await parseProject(record.snapshot);
    if (project.manifest.projectId !== id) throw new ProjectError('invalid');
    return project;
  }

  async remove(id: string, expectedTime?: string): Promise<void> {
    if (!isId(id)) throw new ProjectError('invalid');
    const raw = await this.store.read(id);
    if (raw === null) return;
    // A reinstall after the confirmation opened can reuse the version's ID.
    if (
      expectedTime &&
      templateRecord(raw, id)?.summary.updatedAt !== expectedTime
    )
      throw new ProjectError('conflict');
    await this.store.remove(id, raw);
  }
}

export type Invoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;
export class NativeStore implements SnapshotStore {
  constructor(
    private readonly invoke: Invoke,
    private readonly cleanupFailed?: () => void,
  ) {}
  private async call<T>(
    operation: string,
    args?: Record<string, unknown>,
  ): Promise<T> {
    try {
      return await this.invoke<T>(operation, args);
    } catch (error) {
      throw new ProjectError(error === 'conflict' ? 'conflict' : 'storage');
    }
  }
  keys() {
    return this.call<string[]>('project_list');
  }
  read(id: string) {
    return this.call<string | null>('project_read', { id });
  }
  readPrevious(id: string) {
    return this.call<string | null>('project_read_previous', { id });
  }
  write(id: string, expected: string | null, value: string) {
    return this.call<void>('project_write', { id, expected, value });
  }
  async writePair(
    source: SnapshotUpdate,
    destination: SnapshotUpdate,
    movingPages: readonly string[],
  ) {
    // Fingerprint the entire prior envelope, including its recovery data.
    // Sending all four envelopes can exceed the WebView's IPC string limit.
    const compact = async ({ id, expected, value }: SnapshotUpdate) => ({
      id,
      value,
      revision: await sha256(new TextEncoder().encode(expected)),
    });
    const args = {
      source: await compact(source),
      destination: await compact(destination),
    };
    // Desktop drafts live in the current webview profile, outside the two
    // native project files. Invalidate older draft writers before dispatch.
    const finish = movingPages.length
      ? await new IndexedDbStore().prepareTransferDrafts(source.id, movingPages)
      : undefined;
    let protection: 'keep' | 'release' = 'keep';
    try {
      await this.invoke<void>('project_transfer', args);
    } catch (error) {
      if (error === 'conflict' || error === 'storage' || error === 'invalid') {
        // Only a definite rejection and the exact original source allow
        // this session to resume writing drafts. Never replay a file write.
        if (
          finish &&
          (await this.read(source.id).catch(() => null)) === source.expected
        )
          protection = 'release';
        throw new ProjectError(error);
      }
      // A lost IPC reply can also mean the second rename already happened.
      throw new PartialTransferError();
    } finally {
      // A failed cleanup leaves the reservation in place, which still blocks
      // stale writers. Never turn a committed file move into a reported failure.
      await finish?.(protection).catch(() => {});
    }
  }
  async remove(id: string, expected: string): Promise<void> {
    purgeable(id, expected);
    await this.call<void>('project_remove', { id, expected });
    if (typeof indexedDB !== 'undefined')
      await new IndexedDbStore()
        .forgetDrafts(id)
        .catch(() => this.cleanupFailed?.());
  }
}
