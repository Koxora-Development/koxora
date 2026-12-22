import {
  isId,
  parseProject,
  ProjectError,
  serializeProject,
  sha256,
  type Project,
} from '@koxora/project';
interface SnapshotUpdate {
  id: string;
  expected: string;
  value: string;
}
export class PartialTransferError extends Error {}
export interface SnapshotStore {
  /** Commit both revisions together where the storage engine supports transactions. */
  writePair?(
    source: SnapshotUpdate,
    destination: SnapshotUpdate,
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
  async save(project: Project, expected: string | null): Promise<string> {
    const next = await this.revision(project, expected);
    await this.store.write(project.manifest.projectId, expected, next);
    return next;
  }
  async saveTransfer(
    source: Project,
    sourceToken: string,
    destination: Project,
    destinationToken: string,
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
      conflict: () => void,
    ) => void,
  ): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      let value: T;
      let conflict = false;
      let tx: IDBTransaction;
      try {
        tx = db.transaction(this.storeName, mode);
        tx.oncomplete = () => {
          db.close();
          resolve(value);
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          reject(new ProjectError(conflict ? 'conflict' : 'storage'));
        };
        action(
          tx.objectStore(this.storeName),
          (next) => {
            value = next;
          },
          () => {
            conflict = true;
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
  protected async removeMatching(id: string, expected: string): Promise<void> {
    await this.transaction<void>('readwrite', (store, done, conflict) => {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result !== expected) {
          conflict();
          return;
        }
        try {
          store.delete(id);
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

export class IndexedDbStore extends IndexedDbRecords implements SnapshotStore {
  constructor(factory: () => IDBFactory = () => indexedDB) {
    super('koxora-projects', 'projects', factory);
  }

  writePair(source: SnapshotUpdate, destination: SnapshotUpdate) {
    if (
      source.id === destination.id ||
      !isId(source.id) ||
      !isId(destination.id)
    )
      return Promise.reject(new ProjectError('invalid'));
    return this.transaction<void>('readwrite', (store, done, conflict) => {
      const first = store.get(source.id);
      const second = store.get(destination.id);
      second.onsuccess = () => {
        if (
          first.result !== source.expected ||
          second.result !== destination.expected
        ) {
          conflict();
          return;
        }
        try {
          store.put(destination.value, destination.id);
          store.put(source.value, source.id);
          done(undefined);
        } catch {
          store.transaction.abort();
        }
      };
    });
  }
  async remove(id: string, expected: string): Promise<void> {
    purgeable(id, expected);
    await this.removeMatching(id, expected);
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
}

interface LocalTemplateRecord {
  summary: LocalTemplateSummary;
  snapshot: string;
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
  return { summary, snapshot: data.snapshot };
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
      if (record) items.push(record.summary);
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async save(project: Project): Promise<LocalTemplateSummary> {
    const summary: LocalTemplateSummary = {
      id: project.manifest.projectId,
      title: project.manifest.title,
      updatedAt: project.manifest.updatedAt,
      documents: project.documents.length,
      pages: project.documents.reduce(
        (count, doc) => count + doc.pages.length,
        0,
      ),
    };
    const snapshot = await serializeProject(project);
    await this.store.write(
      summary.id,
      null,
      JSON.stringify({ summary, snapshot }),
    );
    return summary;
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

  async remove(id: string): Promise<void> {
    if (!isId(id)) throw new ProjectError('invalid');
    const raw = await this.store.read(id);
    if (raw !== null) await this.store.remove(id, raw);
  }
}

export type Invoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;
export class NativeStore implements SnapshotStore {
  constructor(private readonly invoke: Invoke) {}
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
  async remove(id: string, expected: string): Promise<void> {
    purgeable(id, expected);
    await this.call<void>('project_remove', { id, expected });
  }
}
