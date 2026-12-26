import { isId, parseProject, ProjectError, sha256 } from '@koxora/project';
import type { ProjectRepository, SnapshotUpdate } from './index';

// A receipt is a list of fingerprints, never a second library of private
// drawings or prompts. The original bytes live in each saved envelope.
type Fingerprint = { id: string; before: string; after: string };
export type BatchReceipt = {
  id: string;
  time: number;
  completed: boolean;
  targets: Fingerprint[];
};
export type RecoveryItem = {
  id: string;
  title?: string;
  state: 'available' | 'unchanged' | 'changed';
};
export type ReceiptStorage = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'
>;
const digest = (text: string) => sha256(new TextEncoder().encode(text));
const validDigest = (s: unknown) =>
  typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
function checked(raw: string | null, id: string): BatchReceipt {
  if (!raw || raw.length > 8192) throw new ProjectError('invalid');
  const data = JSON.parse(raw);
  if (
    !data ||
    data.id !== id ||
    !isId(id) ||
    typeof data.completed !== 'boolean' ||
    !Number.isSafeInteger(data.time) ||
    data.time < 0 ||
    data.time > 8640000000000000 ||
    !Array.isArray(data.targets) ||
    !data.targets.length ||
    data.targets.length > 16 ||
    !data.targets.every(
      (item: Fingerprint) =>
        item &&
        isId(item.id) &&
        validDigest(item.before) &&
        validDigest(item.after),
    ) ||
    new Set(data.targets.map((item: Fingerprint) => item.id)).size !==
      data.targets.length
  )
    throw new ProjectError('invalid');
  return data;
}
export class BatchRecovery {
  private constructor(
    private readonly storage: ReceiptStorage,
    private readonly prefix: string,
  ) {}
  static async forDirectory(storage: ReceiptStorage, directory: string) {
    if (!directory || typeof directory !== 'string')
      throw new ProjectError('storage');
    return new BatchRecovery(
      storage,
      'koxora.ai-batch.v1.' + (await digest(directory)) + '.',
    );
  }
  list() {
    const receipts: BatchReceipt[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (!key?.startsWith(this.prefix)) continue;
      try {
        receipts.push(
          checked(this.storage.getItem(key), key.slice(this.prefix.length)),
        );
      } catch {
        /* A broken receipt cannot authorize recovery of any file. */
      }
    }
    return receipts.sort((a, b) => b.time - a.time);
  }
  private read(id: string) {
    return checked(this.storage.getItem(this.prefix + id), id);
  }
  private store(receipt: BatchReceipt) {
    const text = JSON.stringify(receipt),
      key = this.prefix + receipt.id;
    this.storage.setItem(key, text);
    if (this.storage.getItem(key) !== text) throw new ProjectError('storage');
  }
  forget(id: string) {
    this.read(id);
    this.storage.removeItem(this.prefix + id);
  }
  purge(ids: readonly string[]) {
    const removed = new Set(ids);
    for (const entry of this.list()) {
      const targets = entry.targets.filter((t) => !removed.has(t.id));
      if (targets.length === entry.targets.length) continue;
      if (targets.length) this.store({ ...entry, targets });
      else this.forget(entry.id);
    }
  }
  async prepare(updates: readonly SnapshotUpdate[]) {
    const targets: Fingerprint[] = [];
    for (const { id, expected, value } of updates) {
      if (value === expected) continue;
      const before = JSON.parse(expected).current;
      if (typeof before !== 'string' || JSON.parse(value).previous !== before)
        throw new ProjectError('invalid');
      targets.push({
        id,
        before: await digest(before),
        after: await digest(value),
      });
    }
    if (!targets.length) return;
    const receipt = {
      id: crypto.randomUUID(),
      time: Date.now(),
      completed: false,
      targets,
    };
    checked(JSON.stringify(receipt), receipt.id);
    // Persist the intent before the first file can change.
    this.store(receipt);
    return (outcome: 'saved' | 'rolledBack') => {
      try {
        if (outcome === 'rolledBack') {
          this.forget(receipt.id);
          return;
        }
        this.store({ ...receipt, completed: true });
        for (const old of this.list()
          .filter((r) => r.completed)
          .slice(8))
          this.forget(old.id);
      } catch {
        /* Leave an uncertain receipt visible. No extra file writes. */
      }
    };
  }
  private async inspectTarget(
    repository: ProjectRepository,
    target: Fingerprint,
  ): Promise<{
    item: RecoveryItem;
    change?: { id: string; expected: string };
  }> {
    const { id, before, after } = target;
    try {
      const current = await repository.open(id);
      const record = JSON.parse(current.token);
      const title = current.project.manifest.title;
      if ((await digest(record.current)) === before)
        return { item: { id, title, state: 'unchanged' } };
      if (
        (await digest(current.token)) !== after ||
        typeof record.previous !== 'string' ||
        (await digest(record.previous)) !== before
      )
        return { item: { id, title, state: 'changed' } };
      const project = await parseProject(record.previous);
      if (project.manifest.projectId !== id) throw new ProjectError('invalid');
      return {
        item: { id, title, state: 'available' },
        change: { id, expected: current.token },
      };
    } catch {
      return { item: { id, state: 'changed' } };
    }
  }
  async inspect(repository: ProjectRepository, id: string) {
    const rows: RecoveryItem[] = [];
    for (const target of this.read(id).targets)
      rows.push((await this.inspectTarget(repository, target)).item);
    return rows;
  }
  async restore(
    repository: ProjectRepository,
    reviewed: BatchReceipt,
    approved: readonly string[],
    valid: () => boolean,
  ) {
    const id = reviewed.id;
    const receipt = this.read(id);
    if (JSON.stringify(reviewed) !== JSON.stringify(receipt))
      throw new ProjectError('conflict');
    if (!approved.length || new Set(approved).size !== approved.length)
      throw new ProjectError('invalid');
    const changes: { id: string; expected: string }[] = [];
    for (const target of receipt.targets) {
      if (!approved.includes(target.id)) continue;
      const { change } = await this.inspectTarget(repository, target);
      if (!change) throw new ProjectError('conflict');
      changes.push(change);
    }
    if (changes.length !== approved.length || !valid())
      throw new ProjectError('conflict');
    // Recheck the reviewed receipt, then let the ordinary CAS path validate
    // every project before writing. A crash during restore remains resumable.
    if (JSON.stringify(this.read(id)) !== JSON.stringify(receipt))
      throw new ProjectError('conflict');
    const pending = { ...receipt, completed: false };
    this.store(pending);
    const matches = () =>
      JSON.stringify(this.read(id)) === JSON.stringify(pending);
    const restored = await repository.restorePreviousBatch(
      changes,
      () => valid() && matches(),
    );
    // An interrupted restore must surface on restart. A failed metadata
    // update must never turn a committed file change into an apparent failure.
    try {
      if (matches()) this.store({ ...pending, completed: true });
    } catch {
      /* The pending receipt remains safe to inspect. */
    }
    return restored;
  }
}
