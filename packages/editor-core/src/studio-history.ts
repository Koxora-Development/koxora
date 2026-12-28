import { importPageCode, applyPageCode, type PageCode } from './page-code';
import type { AssistantPlan } from './assistant';
import {
  applyDiagramChange,
  syncDiagramEdit,
  type DiagramChange,
} from './diagram-source';
import {
  documentDelta,
  restoreDocuments,
  type DocumentDelta,
} from './document-delta';
import {
  datasetProvenance,
  prepareDatasetRefresh,
  sameDatasetRows,
  sameDatasetValues,
  withDatasetProvenance,
} from './dataset-refresh';
import {
  exportProject,
  ARTWORK_FEATURE,
  NETWORK_FEATURE,
  hasNetwork,
  PARTS_FEATURE,
  MANAGED_ARTWORK_KEY,
  readArtwork,
  sha256,
  type Asset,
  ProjectError,
  synchronizeIndexes,
  validateProject,
  type Dataset,
  type Index,
  type Project,
  type Resource,
} from '@koxora/project';
import { applyEdit, type EditCommand } from './editing';
import { applyWorkbook, WorkbookError, type WorkbookCommand } from './workbook';
import {
  workbookResources,
  restoreWorkbookResources,
  stagePageArtwork,
} from './workbook-resources';
import { activePageId, selectPage } from './project-view';
import { actionLink, connectionLink, LINK_KEY } from './links';
interface DocumentEntry {
  title?: { before: string; after: string };
  workbook?: ReturnType<typeof workbookResources>;
  diagramFeatures?: string[];
  addedPartsFeature?: boolean;
  addedArtworkFeature?: boolean;
  artwork?: { asset: Asset; data: Uint8Array };
  delta: DocumentDelta;
  beforePage: string;
  afterPage: string;
  bytes: number;
}
interface ArtworkInsertion {
  id: string;
  assetId: string;
  layerId: string;
  position: { x: number; y: number };
  bytes: Uint8Array;
  mediaType: string;
}

function artworkMembership(
  project: Project,
  { asset, data }: NonNullable<DocumentEntry['artwork']>,
  remove = false,
) {
  const files = { ...project.files };
  const assets = [...project.assets];
  if (remove) {
    const index = assets.findIndex((a) => a.id === asset.id);
    if (index < 0 || files[asset.path] !== data)
      throw new ProjectError('conflict');
    assets.splice(index, 1);
    delete files[asset.path];
  } else {
    if (Object.hasOwn(files, asset.path)) throw new ProjectError('conflict');
    assets.push(asset);
    files[asset.path] = data;
  }
  return synchronizeIndexes({ ...project, files, assets });
}
interface DatasetMembershipDelta {
  operation: 'add' | 'remove';
  index: number;
  dataset: Dataset;
  indexItem?: Index['items'][number];
  resource?: Resource;
}
export interface DatasetCellEdit {
  datasetId: string;
  fieldId: string;
  rowIndex: number;
  value: string | number | boolean | null;
}
interface DatasetCellDelta extends Omit<DatasetCellEdit, 'value'> {
  operation: 'cell';
  before: DatasetCellEdit['value'];
  after: DatasetCellEdit['value'];
}
interface DatasetRefreshDelta {
  operation: 'refresh';
  datasetId: string;
  before: { rows: Dataset['rows']; provenance: Dataset['source'] };
  after: { rows: Dataset['rows']; provenance: Dataset['source'] };
}
type DatasetDelta =
  DatasetMembershipDelta | DatasetCellDelta | DatasetRefreshDelta;
type Entry = DocumentEntry | { dataset: DatasetDelta; bytes: number };
interface EditGroup {
  id: string;
  documentId: string;
  pageId: string;
  at: number;
}
export type GroupedEditCommand = EditCommand & { historyGroup?: string };

function updatedAt(project: Project, now: string) {
  return new Date(
    Math.max(Date.parse(now), Date.parse(project.manifest.updatedAt)),
  ).toISOString();
}

function replaceDataset(
  project: Project,
  index: number,
  dataset: Dataset,
  now: string,
): Project {
  const datasets = [...project.datasets];
  datasets[index] = dataset;
  const next = {
    ...project,
    datasets,
    manifest: { ...project.manifest, updatedAt: updatedAt(project, now) },
  };
  validateProject(next);
  return next;
}

function applyDatasetCellDelta(
  project: Project,
  change: DatasetCellDelta,
  undo: boolean,
  now: string,
): Project {
  const { datasetId, fieldId, rowIndex } = change;
  const index = project.datasets.findIndex((item) => item.id === datasetId);
  const dataset = project.datasets[index];
  const row = dataset?.rows[rowIndex];
  if (!row || row[fieldId] !== (undo ? change.after : change.before))
    throw new ProjectError('conflict');
  const rows = [...dataset.rows];
  rows[rowIndex] = { ...row, [fieldId]: undo ? change.before : change.after };
  return replaceDataset(project, index, { ...dataset, rows }, now);
}

function applyDatasetRefreshDelta(
  project: Project,
  change: DatasetRefreshDelta,
  undo: boolean,
  now: string,
): Project {
  const index = project.datasets.findIndex(
    (item) => item.id === change.datasetId,
  );
  const dataset = project.datasets[index];
  const previous = undo ? change.after : change.before;
  const next = undo ? change.before : change.after;
  if (
    !dataset ||
    !sameDatasetRows(dataset.rows, previous.rows) ||
    !sameDatasetValues(datasetProvenance(dataset.source), previous.provenance)
  )
    throw new ProjectError('conflict');
  const source = sameDatasetValues(previous.provenance, next.provenance)
    ? dataset.source
    : withDatasetProvenance(dataset.source, next.provenance);
  return replaceDataset(
    project,
    index,
    { ...dataset, rows: next.rows, source },
    now,
  );
}

function datasetMembershipValue(dataset: Dataset): string {
  const source = Object.keys(dataset.source)
    .sort()
    .map((key) => [key, dataset.source[key]]);
  return JSON.stringify({ ...dataset, source });
}

function applyDatasetDelta(
  project: Project,
  change: DatasetDelta,
  undo: boolean,
  now: string,
): Project {
  if (change.operation === 'cell')
    return applyDatasetCellDelta(project, change, undo, now);
  if (change.operation === 'refresh')
    return applyDatasetRefreshDelta(project, change, undo, now);
  const { dataset, index, indexItem, resource } = change;
  const path = `datasets/${dataset.id}.json`;
  const add = (change.operation === 'add') !== undo;
  const datasets = [...project.datasets];
  const resources = { ...project.manifest.resources };
  let indexes = project.indexes;
  if (add) {
    if (
      index > datasets.length ||
      datasets.some((item) => item.id === dataset.id) ||
      Object.hasOwn(project.files, path) ||
      Object.hasOwn(resources, path)
    )
      throw new WorkbookError('invalid');
    datasets.splice(index, 0, dataset);
    if (resource) resources[path] = resource;
    if (indexItem) {
      const datasetIndex = indexes.datasets;
      indexes = {
        ...indexes,
        datasets: {
          ...datasetIndex,
          items: [...datasetIndex.items, indexItem],
        },
      };
    }
  } else {
    const current = datasets[index];
    // Refresh history can reconstruct equivalent provenance in a different key order.
    if (
      !current ||
      (current !== dataset &&
        datasetMembershipValue(current) !== datasetMembershipValue(dataset))
    )
      throw new WorkbookError('invalid');
    datasets.splice(index, 1);
    delete resources[path];
  }
  const next = synchronizeIndexes({
    ...project,
    datasets,
    indexes,
    manifest: {
      ...project.manifest,
      resources,
      updatedAt: updatedAt(project, now),
    },
  });
  try {
    validateProject(next);
  } catch (error) {
    if (
      !add &&
      error instanceof ProjectError &&
      (error.reason === 'datasetReference' || error.reason === 'reference')
    )
      throw new WorkbookError('references');
    throw error;
  }
  return next;
}

/** Group IDs describe one live field/session; this metadata never enters project data. */
export function groupEdit<T extends EditCommand>(
  command: T,
  historyGroup: string,
): T & { historyGroup: string } {
  return { ...command, historyGroup };
}
/** Chronological workbook history: deleting a page and its earlier edits can both be undone.
 * Only newly inserted artwork contributes binary bytes to history. Camera changes do not consume history entries.
 */
export class StudioHistory {
  private undo: Entry[] = [];
  private redo: Entry[] = [];
  private projectId = '';
  private group: (EditGroup & { entry: DocumentEntry }) | null = null;
  constructor(
    readonly maxEntries = 100,
    readonly maxBytes = 16 * 1024 * 1024,
  ) {}
  clear() {
    this.undo = [];
    this.redo = [];
    this.projectId = '';
    this.group = null;
  }
  status(_project?: Project, _documentId?: string, _pageId?: string) {
    void _project;
    void _documentId;
    void _pageId;
    return { undo: this.undo.length, redo: this.redo.length };
  }
  private append(projectId: string, entry: Entry | null, replace = false) {
    if (entry && entry.bytes > this.maxBytes)
      throw new WorkbookError('historyLimit');
    if (this.projectId !== projectId) this.clear();
    this.projectId = projectId;
    this.redo = [];
    this.group = null;
    if (replace) this.undo.pop();
    // Editing a field back to its original value leaves no artificial undo step.
    if (entry) this.undo.push(entry);
    while (
      this.undo.length > this.maxEntries ||
      this.undo.reduce((n, e) => n + e.bytes, 0) > this.maxBytes
    )
      this.undo.shift();
  }
  private record(...args: Parameters<StudioHistory['prepareRecord']>) {
    const staged = this.prepareRecord(...args);
    staged.commit();
    return staged.project;
  }
  private prepareRecord(
    before: Project,
    after: Project,
    beforePage: string,
    afterPage: string,
    group?: EditGroup,
    diagramFeatures?: string[],
    workbook?: DocumentEntry['workbook'],
  ) {
    if (
      !before.manifest.requiredFeatures.includes(NETWORK_FEATURE) &&
      after.manifest.requiredFeatures.includes(NETWORK_FEATURE)
    )
      diagramFeatures = [
        ...new Set([...(diagramFeatures ?? []), NETWORK_FEATURE]),
      ];
    const last = this.undo.at(-1);
    const previous = last && 'delta' in last ? last : undefined;
    const coalesce =
      group &&
      this.group &&
      previous === this.group.entry &&
      this.projectId === before.manifest.projectId &&
      group.id === this.group.id &&
      group.documentId === this.group.documentId &&
      group.pageId === this.group.pageId &&
      group.at >= this.group.at &&
      group.at - this.group.at <= 1500;
    let delta = documentDelta(before.documents, after.documents);
    const title =
      before.manifest.title !== after.manifest.title
        ? { before: before.manifest.title, after: after.manifest.title }
        : undefined;
    if (!delta.length && !title) {
      // Even a no-op command from another control ends a contiguous typing group.
      return {
        project: before,
        commit: () => {
          if (!coalesce) this.group = null;
        },
      };
    }
    let replace = false;
    if (coalesce && previous) {
      try {
        const original = restoreDocuments(
          before.documents,
          previous.delta,
          true,
        );
        delta = documentDelta(original, after.documents);
        replace = true;
      } catch {
        // An externally changed field cannot be folded into an older baseline.
      }
    }
    const entry: DocumentEntry = {
      title,
      diagramFeatures:
        replace && previous?.diagramFeatures
          ? [
              ...new Set([
                ...previous.diagramFeatures,
                ...(diagramFeatures ?? []),
              ]),
            ]
          : diagramFeatures,
      addedPartsFeature:
        (replace && previous?.addedPartsFeature) ||
        (!before.manifest.requiredFeatures.includes(PARTS_FEATURE) &&
          after.manifest.requiredFeatures.includes(PARTS_FEATURE)),
      delta,
      beforePage: replace ? previous!.beforePage : beforePage,
      afterPage,
      workbook,
      bytes:
        JSON.stringify(delta).length * 2 +
        (workbook?.bytes ?? 0) +
        (title ? JSON.stringify(title).length * 2 : 0),
    };
    if (entry.bytes > this.maxBytes) throw new WorkbookError('historyLimit');
    // A no-op typing group has no undo record to remove its feature flag.
    if (
      replace &&
      !delta.length &&
      !title &&
      entry.diagramFeatures?.includes(NETWORK_FEATURE) &&
      !after.documents.some((d) => d.pages.some(hasNetwork))
    ) {
      after = {
        ...after,
        manifest: {
          ...after.manifest,
          requiredFeatures: after.manifest.requiredFeatures.filter(
            (name) => name !== NETWORK_FEATURE,
          ),
        },
      };
    }
    return {
      project: after,
      commit: () => {
        this.append(
          before.manifest.projectId,
          delta.length || title ? entry : null,
          replace,
        );
        this.group =
          group && this.undo.at(-1) === entry ? { ...group, entry } : null;
      },
    };
  }
  execute(
    project: Project,
    documentId: string,
    pageId: string,
    command: GroupedEditCommand,
    now: string,
  ) {
    return this.record(
      project,
      syncDiagramEdit(
        project,
        applyEdit(project, documentId, pageId, command, now),
        documentId,
        pageId,
      ),
      pageId,
      pageId,
      typeof command.historyGroup === 'string' &&
        command.historyGroup.length > 0 &&
        command.historyGroup.length <= 256
        ? {
            id: command.historyGroup,
            documentId,
            pageId,
            at: Date.parse(now),
          }
        : undefined,
    );
  }
  pageCode(
    project: Project,
    documentId: string,
    base: PageCode,
    text: string,
    makeId: () => string,
    now: string,
    group: string,
  ) {
    const pageId = base.page.id;
    if (activePageId(project) !== pageId) throw new ProjectError('conflict');
    const { next: edited, code } = applyPageCode(
      project,
      documentId,
      base,
      text,
      makeId,
      now,
    );
    const next = syncDiagramEdit(project, edited, documentId, pageId);
    const currentCode =
      next === edited
        ? code
        : {
            ...code,
            page: next.documents
              .find((d) => d.id === documentId)!
              .pages.find((p) => p.id === pageId)!,
          };
    const features = next.manifest.requiredFeatures.filter(
      (name) => !project.manifest.requiredFeatures.includes(name),
    );
    const saved = this.record(
      project,
      next,
      pageId,
      pageId,
      { id: 'page-code:' + group, documentId, pageId, at: Date.parse(now) },
      features,
    );
    return { project: saved, code: saved === project ? base : currentCode };
  }
  // The draw.io converter assigns fresh IDs and produces self-contained
  // pages. Validate them in the destination before preparing a single undo.
  preparePageImport(before: Project, documentId: string, source: Project) {
    const imported = source.documents[0];
    const target = before.documents.find((d) => d.id === documentId);
    if (
      !target ||
      source.documents.length !== 1 ||
      !imported.pages.length ||
      source.datasets.length
    )
      throw new ProjectError('invalid');
    const { actions } = imported;
    const { base, pages } = stagePageArtwork(before, source);
    const pageIds = new Set(pages.map((page) => page.id));
    const nodeIds = new Set<string>();
    for (const page of pages) {
      for (const node of page.nodes) {
        if (node.extensions[LINK_KEY] !== undefined)
          throw new ProjectError('invalid');
        nodeIds.add(node.id);
      }
      for (const edge of page.connections) {
        const link = connectionLink(edge);
        if (
          link.state !== 'none' &&
          (link.state !== 'ready' ||
            link.target.type !== 'page' ||
            !pageIds.has(link.target.pageId))
        )
          throw new ProjectError('invalid');
      }
    }
    for (const action of actions) {
      const link = actionLink(action);
      if (
        !nodeIds.delete(action.targetId) ||
        link?.type !== 'page' ||
        !pageIds.has(link.pageId)
      )
        throw new ProjectError('invalid');
    }
    const features = source.manifest.requiredFeatures.filter(
      (name) => !before.manifest.requiredFeatures.includes(name),
    );
    const next = selectPage(
      {
        ...base,
        documents: before.documents.map((d) =>
          d === target
            ? {
                ...d,
                pages: [...d.pages, ...pages],
                actions: [...d.actions, ...actions],
              }
            : d,
        ),
        manifest: {
          ...before.manifest,
          requiredFeatures: [...before.manifest.requiredFeatures, ...features],
        },
      },
      documentId,
      pages[0].id,
    );
    validateProject(next);
    if (activePageId(next) !== pages[0].id) throw new ProjectError('conflict');
    return this.prepareRecord(
      before,
      next,
      activePageId(before),
      pages[0].id,
      undefined,
      features,
      next.assets.length !== before.assets.length
        ? workbookResources(before, next)
        : undefined,
    );
  }
  importPage(
    project: Project,
    documentId: string,
    base: PageCode,
    text: string,
    makeId: () => string,
    now: string,
  ) {
    const next = importPageCode(project, documentId, base, text, makeId, now);
    const features = next.manifest.requiredFeatures.filter(
      (name) => !project.manifest.requiredFeatures.includes(name),
    );
    return this.record(
      project,
      next,
      base.page.id,
      activePageId(next),
      undefined,
      features,
    );
  }
  workspace(plan: AssistantPlan) {
    if (plan.before.manifest.title !== plan.after.manifest.title)
      throw new ProjectError('conflict');
    const staged = this.prepareWorkspace(plan);
    staged.commit();
    return staged.project;
  }
  // Validate and budget the edit before storage starts. The host holds the
  // navigation lock until the batch succeeds and only then publishes Undo.
  prepareWorkspace({ before, after, changes }: AssistantPlan) {
    if (
      before.manifest.projectId !== after.manifest.projectId ||
      changes.some((c) => c.op === 'deleteProject')
    )
      throw new ProjectError('conflict');
    const page = activePageId(before);
    const parent = after.documents.find((d) =>
      d.pages.some((p) => p.id === page),
    );
    const next = parent ? selectPage(after, parent.id, page) : after;
    const features = next.manifest.requiredFeatures.filter(
      (name) => !before.manifest.requiredFeatures.includes(name),
    );
    validateProject(next);
    return this.prepareRecord(
      before,
      next,
      page,
      activePageId(next),
      undefined,
      features,
      changes.some((c) => c.op === 'deleteDocument')
        ? workbookResources(before, next)
        : undefined,
    );
  }
  diagram(
    project: Project,
    change: DiagramChange,
    makeId: () => string,
    now: string,
  ) {
    const next = applyDiagramChange(project, change, makeId, now);
    const added = next.manifest.requiredFeatures.filter(
      (name) => !project.manifest.requiredFeatures.includes(name),
    );
    return this.record(
      project,
      next,
      activePageId(project),
      activePageId(next),
      change.live
        ? {
            id: 'source:' + change.live.group,
            documentId: project.documents.find((d) =>
              d.pages.some((p) => p.id === change.pageId),
            )!.id,
            pageId: change.pageId,
            at: Date.parse(now),
          }
        : undefined,
      added,
    );
  }
  workbook(
    project: Project,
    command: WorkbookCommand,
    makeId: () => string,
    now: string,
  ) {
    const next = applyWorkbook(project, command, makeId, now);
    return this.record(
      project,
      next,
      activePageId(project),
      activePageId(next),
      undefined,
      next.manifest.requiredFeatures.filter(
        (name) => !project.manifest.requiredFeatures.includes(name),
      ),
      command.type === 'batch' ||
        command.type === 'duplicateDocument' ||
        command.type === 'deleteDocument'
        ? workbookResources(project, next)
        : undefined,
    );
  }
  async insertArtwork(
    project: Project,
    documentId: string,
    pageId: string,
    input: ArtworkInsertion,
    now: string,
    canCommit?: () => boolean,
  ) {
    const data = input.bytes.slice();
    const { mediaType, id, layerId, position, assetId } = input;
    const art = readArtwork(mediaType, data);
    const [w, h] =
      art.type === 'png' ? [art.width, art.height] : art.viewBox.slice(2);
    const scale =
      art.type === 'png'
        ? Math.min(1, 360 / Math.max(w, h))
        : 180 / Math.max(w, h);
    const width = Math.max(8, w * scale);
    const height = Math.max(8, h * scale);
    const hash = await sha256(data);
    const existing = project.assets.find(
      (a) => a.sha256 === hash && a.mediaType === mediaType,
    );
    const artwork = existing
      ? undefined
      : {
          data,
          asset: {
            id: assetId,
            path: 'assets/' + hash,
            sha256: hash,
            size: data.length,
            mediaType,
            extensions: { [MANAGED_ARTWORK_KEY]: 1 },
          },
        };
    const next = applyEdit(
      artwork ? artworkMembership(project, artwork) : project,
      documentId,
      pageId,
      {
        type: 'insert',
        id,
        kind: 'rectangle',
        position,
        layerId,
        artworkId: existing?.id ?? assetId,
        geometry: {
          x: position.x - width / 2,
          y: position.y - height / 2,
          width,
          height,
          rotation: 0,
        },
      },
      now,
    );
    const delta = documentDelta(project.documents, next.documents);
    const bytes =
      JSON.stringify(delta).length * 2 + (artwork?.data.length ?? 0);
    if (bytes > this.maxBytes) throw new WorkbookError('historyLimit');
    await exportProject(next);
    if (canCommit && !canCommit()) throw new ProjectError('conflict');
    this.append(project.manifest.projectId, {
      delta,
      bytes,
      beforePage: pageId,
      afterPage: pageId,
      artwork,
      addedArtworkFeature:
        !project.manifest.requiredFeatures.includes(ARTWORK_FEATURE),
    });
    return next;
  }
  private async preflightDatasetChange(
    project: Project,
    change: DatasetDelta,
    now: string,
    canCommit?: () => boolean,
  ): Promise<Project> {
    const next = applyDatasetDelta(project, change, false, now);
    const entry: Entry = {
      dataset: change,
      bytes: JSON.stringify(change).length * 2,
    };
    if (entry.bytes > this.maxBytes) throw new WorkbookError('historyLimit');
    await exportProject(next);
    if (canCommit && !canCommit()) throw new ProjectError('conflict');
    this.append(project.manifest.projectId, entry);
    return next;
  }
  async addDataset(
    project: Project,
    dataset: Dataset,
    now: string,
    canCommit?: () => boolean,
  ): Promise<Project> {
    return this.preflightDatasetChange(
      project,
      {
        operation: 'add',
        index: project.datasets.length,
        dataset: structuredClone(dataset),
      },
      now,
      canCommit,
    );
  }
  async refreshDataset(
    project: Project,
    expected: Dataset,
    incoming: Dataset,
    header: boolean,
    now: string,
    canCommit?: () => boolean,
  ): Promise<Project> {
    if (
      project.datasets.find((dataset) => dataset.id === expected.id) !==
        expected ||
      (canCommit && !canCommit())
    )
      throw new ProjectError('conflict');
    const before = {
      rows: expected.rows,
      provenance: datasetProvenance(expected.source),
    };
    const after = prepareDatasetRefresh(expected, incoming, header);
    if (
      sameDatasetRows(before.rows, after.rows) &&
      sameDatasetValues(before.provenance, after.provenance)
    )
      return project;
    return this.preflightDatasetChange(
      project,
      { operation: 'refresh', datasetId: expected.id, before, after },
      now,
      canCommit,
    );
  }
  async editDatasetCell(
    project: Project,
    edit: DatasetCellEdit,
    now: string,
    canCommit?: () => boolean,
  ): Promise<Project> {
    const { datasetId, fieldId, rowIndex, value: after } = edit;
    const dataset = project.datasets.find((item) => item.id === datasetId);
    const field = dataset?.fields.find((item) => item.id === fieldId);
    const before = dataset?.rows[rowIndex]?.[fieldId];
    if (
      !Number.isInteger(rowIndex) ||
      rowIndex < 0 ||
      !field ||
      field.type === 'json' ||
      before === undefined ||
      (typeof before === 'object' && before !== null)
    )
      throw new WorkbookError('invalid');
    if (before === after) return project;
    return this.preflightDatasetChange(
      project,
      {
        operation: 'cell',
        datasetId,
        fieldId,
        rowIndex,
        before,
        after,
      },
      now,
      canCommit,
    );
  }
  removeDataset(project: Project, id: string, now: string): Project {
    const index = project.datasets.findIndex((dataset) => dataset.id === id);
    if (index === -1) return project;
    const change: DatasetMembershipDelta = {
      operation: 'remove',
      index,
      dataset: project.datasets[index],
      indexItem: project.indexes.datasets.items.find((item) => item.id === id),
      resource: project.manifest.resources[`datasets/${id}.json`],
    };
    const next = applyDatasetDelta(project, change, false, now);
    this.append(project.manifest.projectId, {
      dataset: change,
      bytes: JSON.stringify(change).length * 2,
    });
    return next;
  }
  travel(
    project: Project,
    _documentId: string,
    _pageId: string,
    direction: 'undo' | 'redo',
    now: string,
  ): Project {
    this.group = null;
    if (this.projectId !== project.manifest.projectId) return project;
    const from = direction === 'undo' ? this.undo : this.redo,
      to = direction === 'undo' ? this.redo : this.undo;
    const entry = from.at(-1);
    if (!entry) return project;
    if ('dataset' in entry) {
      const next = applyDatasetDelta(
        project,
        entry.dataset,
        direction === 'undo',
        now,
      );
      from.pop();
      to.push(entry);
      return next;
    }
    const views = new Map(
      project.documents.flatMap((d) => d.pages).map((p) => [p.id, p]),
    );
    const documents = restoreDocuments(
      project.documents,
      entry.delta,
      direction === 'undo',
    ).map((d) => ({
      ...d,
      pages: d.pages.map((p) => {
        const current = views.get(p.id);
        return current
          ? {
              ...p,
              viewport: current.viewport,
              presentation: current.presentation,
            }
          : p;
      }),
    }));
    let next = synchronizeIndexes({
      ...project,
      documents,
      manifest: {
        ...project.manifest,
        // A later manual rename is independent of the workbook undo stack.
        title:
          entry.title &&
          project.manifest.title ===
            (direction === 'undo' ? entry.title.after : entry.title.before)
            ? direction === 'undo'
              ? entry.title.before
              : entry.title.after
            : project.manifest.title,
        updatedAt: updatedAt(project, now),
      },
    });
    if (entry.workbook)
      next = restoreWorkbookResources(
        next,
        entry.workbook,
        direction === 'undo',
      );
    if (entry.artwork)
      next = artworkMembership(next, entry.artwork, direction === 'undo');
    if (entry.diagramFeatures) {
      const added = entry.diagramFeatures;
      next.manifest.requiredFeatures =
        direction === 'undo'
          ? next.manifest.requiredFeatures.filter(
              (name) => !added.includes(name),
            )
          : [...new Set([...next.manifest.requiredFeatures, ...added])];
    }
    if (entry.addedArtworkFeature)
      next.manifest.requiredFeatures =
        direction === 'undo'
          ? next.manifest.requiredFeatures.filter(
              (name) => name !== ARTWORK_FEATURE,
            )
          : [...next.manifest.requiredFeatures, ARTWORK_FEATURE];
    if (entry.addedPartsFeature)
      next.manifest.requiredFeatures =
        direction === 'undo'
          ? next.manifest.requiredFeatures.filter(
              (name) => name !== PARTS_FEATURE,
            )
          : [...new Set([...next.manifest.requiredFeatures, PARTS_FEATURE])];
    const pageId = direction === 'undo' ? entry.beforePage : entry.afterPage;
    const doc = documents.find((d) => d.pages.some((p) => p.id === pageId));
    if (doc) next = selectPage(next, doc.id, pageId);
    validateProject(next);
    from.pop();
    to.push(entry);
    return next;
  }
}
