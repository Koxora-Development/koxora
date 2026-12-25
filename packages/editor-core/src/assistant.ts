import {
  DATA_CHART_KIND,
  DEFAULT_LIMITS,
  parseJson,
  createProject,
  validateProject,
  synchronizeIndexes,
  fromPlainText,
  plainText,
  type RichText,
  type Page,
  type Project,
} from '@koxora/project';
import { applyWorkbook } from './workbook';
import { applyEdit, renameProject, type EditCommand } from './editing';
import { buildScene } from './scene';
import { activePageId, selectPage } from './project-view';
import { applyDiagramChange, syncDiagramEdit } from './diagram-source';
import { hasToolCalls, readToolCalls } from './assistant-tool-calls';
import { repairStyleKeys, reviewDiagram } from './assistant-recovery';
import { projectStyles } from './assistant-palette';
import { arrangeAssistantNetwork, isNetworkDevice } from './assistant-network';
import { compileAssistantPage } from './assistant-page';
import { compileAssistantJson, nativePageFields } from './assistant-native';
import { DEFAULT_CONNECTION, readConnection } from './connections';
import { readRichText } from './rich-text';
import {
  CONNECTION_KEY,
  isShapeKind,
  layerStates,
  resolveAppearance,
} from './shapes';
import { readTextRegions, tableCellAnchor } from './text-regions';
import { evaluateTable } from './table-formulas';
import { tidyGeometries } from './interaction';

export { hasToolCalls };
export { reviewProjectColors } from './assistant-palette';

export type AssistantSelection = { project: Project; pages: string[] };
interface Target {
  project: Project;
  documentId: string;
  page: Page;
  nodes: Map<string, string>;
  connections: Map<string, string>;
  wholeDocument: boolean;
  wholeProject: boolean;
}
export interface AssistantScope {
  payload: string;
  activePage?: string;
  targets: Map<string, Target>;
}
function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid workspace proposal');
}
const limit = 256 * 1024;
export const ASSISTANT_PAGE_LIMIT = 64;
const maxActions = 32;
const bytes = (text: string) => new TextEncoder().encode(text).length;

// One local lookup per request. Never send the lookup, real IDs, files, raw
// extensions, source comments, links, formula expressions or data bindings.
export function assistantScope(
  selection: AssistantSelection[],
  active?: Project | null,
  detailTitles?: ReadonlySet<string>,
): AssistantScope {
  let activePage: string | undefined;
  const targets = new Map<string, Target>();
  const pages: unknown[] = [];
  let size = 0;
  const append = (item: unknown) => {
    size += bytes(JSON.stringify(item));
    check(size <= limit);
    pages.push(item);
  };
  const seen = new Set<string>();
  for (const { project, pages: ids } of selection) {
    const selected = new Set(ids);
    check(
      selected.size === ids.length && !seen.has(project.manifest.projectId),
    );
    seen.add(project.manifest.projectId);
    if (!ids.length) continue;
    check(seen.size <= 16);
    const styles = projectStyles(project);
    const wholeProject = project.documents.every((d) =>
      d.pages.every((p) => selected.has(p.id)),
    );
    for (const doc of project.documents) {
      const wholeDocument = doc.pages.every((p) => selected.has(p.id));
      for (const page of doc.pages) {
        if (!selected.delete(page.id)) continue;
        check(pages.length < ASSISTANT_PAGE_LIMIT);
        const key = 'p' + (pages.length + 1);
        if (project === active && page.id === activePageId(project))
          activePage = key;
        const header = {
          page: key,
          ...(key === activePage && { active: true }),
          project: project.manifest.title,
          document: doc.title,
          title: page.title,
          wholeDocument,
          wholeProject,
        };
        const nodes = new Map<string, string>();
        const connectionIds = new Map<string, string>();
        targets.set(key, {
          project,
          documentId: doc.id,
          page,
          nodes,
          connections: connectionIds,
          wholeDocument,
          wholeProject,
        });
        // Keep the address of every granted page. An overview intentionally
        // has no element aliases, so guessed or stale targets cannot be edited.
        if (
          detailTitles &&
          key !== activePage &&
          !detailTitles.has(header.project) &&
          !detailTitles.has(header.document) &&
          !detailTitles.has(header.title)
        ) {
          append({ ...header, overview: true });
          continue;
        }
        const scene = buildScene(page, styles);
        const edges = new Map(scene.connections.map((edge) => [edge.id, edge]));
        const aliases = new Map<string, string>();
        const shapes = scene.nodes.flatMap((n) => {
          if (
            !isShapeKind(n.kind) &&
            n.kind !== DATA_CHART_KIND &&
            n.kind !== 'freehand'
          )
            return [];
          check(nodes.size < 1000);
          const id = 'n' + (nodes.size + 1);
          aliases.set(n.id, id);
          nodes.set(id, n.id);
          const { x, y, width, height, rotation } = n.geometry;
          const region = n.textRegions;
          const text =
            region?.type === 'table'
              ? evaluateTable(region).map((row, r) =>
                  row.map((v, c) => {
                    const anchor = tableCellAnchor(region, r, c);
                    return anchor.row === r && anchor.column === c ? v : '';
                  }),
                )
              : n.kind === DATA_CHART_KIND || n.kind === 'table'
                ? ''
                : n.label;
          return [
            {
              id,
              kind: n.kind,
              text,
              ...(region?.type === 'container' ? { title: region.title } : {}),
              x,
              y,
              width,
              height,
              rotation,
              editable: n.editable,
              fill: n.style.fill,
              stroke: n.style.stroke,
            },
          ];
        });
        let count = 0;
        const connections = page.connections.flatMap((c) => {
          const from = aliases.get(c.sourceId ?? ''),
            to = aliases.get(c.targetId ?? '');
          const edge = edges.get(c.id);
          if (!from || !to || !edge) return [];
          const id = 'c' + ++count;
          // A locked endpoint also protects the connection, even if its own
          // layer allows edits. Only writable aliases enter the local lookup.
          if (edge.editable) connectionIds.set(id, c.id);
          const { label, arrow, startArrow, routing } = readConnection(c);
          return [
            {
              id,
              from,
              to,
              label,
              arrow,
              startArrow,
              routing,
              stroke: edge.style.stroke,
              editable: edge.editable,
            },
          ];
        });
        append({ ...header, shapes, connections });
      }
    }
    check(!selected.size);
  }
  const payload = JSON.stringify({ pages });
  check(pages.length && bytes(payload) <= limit);
  return { payload, targets, activePage };
}

const fields = {
  renameProject: ['title'],
  renameDocument: ['title'],
  renamePage: ['title'],
  newDocument: ['title'],
  newPage: ['title'],
  duplicatePage: ['title'],
  deleteProject: [],
  deleteDocument: [],
  deletePage: [],
  deleteShape: ['id'],
  diagram: ['title', 'format', 'text'],
  shape: ['id', 'kind', 'x', 'y', 'text'],
  connect: ['from', 'to', 'label'],
  move: ['id', 'dx', 'dy'],
  label: ['id', 'text'],
  cell: ['id', 'row', 'column', 'text'],
  color: ['id', 'fill'],
  stack: ['id', 'position'],
  tidy: [],
} as const;
export type AssistantOperation = keyof typeof fields;
export interface AssistantPlan {
  before: Project;
  after: Project;
  deletion?: boolean;
  changes: {
    op: AssistantOperation;
    // Resolve local namesakes in the review UI. Provider messages use p1, p2, etc.
    pageId: string;
    documentId: string;
    page: string;
    document: string;
    summary: string;
    position?: 'front' | 'back' | 'forward' | 'backward';
    details: string;
  }[];
}
type Row = Record<string, unknown>;
function object(data: unknown): asserts data is Row {
  check(data && typeof data === 'object' && !Array.isArray(data));
}
function word(s: unknown) {
  check(
    typeof s === 'string' &&
      s.length <= 4096 &&
      !/[\u202a-\u202e\u2066-\u2069]/u.test(s),
  );
  return s;
}
function title(value: unknown) {
  const text = word(value).trim();
  check(text.length > 0 && text.length <= 256 && !/\p{Cc}/u.test(text));
  return text;
}
function coordinate(n: unknown) {
  check(typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1000000);
  return n;
}
// Only replace uniformly styled text. A plain proposal cannot express how
// to redistribute different run styles across a rewritten label.
function rewrite(previous: RichText, text: string) {
  if (plainText(previous) === text) return null;
  const first = previous.paragraphs[0];
  const runs = previous.paragraphs.flatMap((p) => p.runs);
  check(
    previous.paragraphs.every((p) => p.align === first.align) &&
      runs.every(
        (r) => JSON.stringify(r.style) === JSON.stringify(runs[0].style),
      ),
  );
  const result = fromPlainText(text, first.align);
  if (runs.length)
    for (const p of result.paragraphs)
      for (const run of p.runs) run.style = { ...runs[0].style };
  return result;
}

function readActionJson(value: string) {
  const data = new TextEncoder().encode(value);
  check(data.length <= limit);
  return parseJson(data, '$', DEFAULT_LIMITS, undefined, {
    rejectRoundedNumbers: true,
  });
}

function workspaceFields(action: Row, allowInferredPage = false) {
  const op = word(action.op) as AssistantOperation;
  check(Object.hasOwn(fields, op));
  const native = op === 'diagram' && action.format === 'json';
  let args: readonly string[] = native ? nativePageFields : fields[op];
  if (op === 'color') {
    if (word(action.id).startsWith('c')) args = ['id', 'stroke'];
    else if (Object.hasOwn(action, 'stroke'))
      args = [...fields.color, 'stroke'];
  }
  const hasPage = Object.hasOwn(action, 'page');
  check(
    (hasPage || (allowInferredPage && (op === 'newPage' || native))) &&
      Object.keys(action).length === args.length + (hasPage ? 2 : 1) &&
      args.every((k) => Object.hasOwn(action, k)),
  );
  return { op, args };
}

export function parseActionProposal(answer: string, scope?: AssistantScope) {
  // Use the very same match for extraction and consent. A JSON example in a
  // longer reply must never qualify for automatic application.
  const reply = answer.trim();
  if (hasToolCalls(reply)) {
    check(bytes(answer) <= limit);
    const actions = readToolCalls(reply, readActionJson, maxActions);
    check(actions.length && bytes(JSON.stringify(actions)) <= limit);
    for (const action of actions) {
      if (action.op === 'createProject' || action.op === 'tool') {
        check(actions.length === 1);
        if (action.op === 'tool')
          check(
            Object.keys(action).length === 2 && typeof action.name === 'string',
          );
        else
          check(
            Object.keys(action).length === 3 && Array.isArray(action.documents),
          );
      } else {
        workspaceFields(action, true);
      }
      if (action.op === 'newPage' && !Object.hasOwn(action, 'page'))
        title(action.title);
    }
    return proposalFor(actions, scope, true, false);
  }
  const fences = reply.match(/^[ \t]*`{3}/gm)?.length ?? 0;
  check(fences <= 2);
  const fenced =
    /^[ \t]*`{3}json[ \t]*\r?\n([\s\S]*?)\r?\n([ \t]*)`{3}[ \t]*$/im.exec(
      reply,
    );
  // Some providers omit the closing Markdown fence. Require the complete
  // JSON value through the end of the reply and allow only project review.
  const open = fences === 1 && /^[ \t]*`{3}json[ \t]*\r?\n/im.exec(reply);
  const text = open
    ? reply.slice(open.index + open[0].length)
    : (fenced?.[1] ?? (reply.startsWith('{') ? reply : null));
  if (!text) return null;
  let repaired = false;
  let extraPair = false;
  let parsed: unknown;
  try {
    parsed = readActionJson(text);
  } catch {
    check(!open && scope?.activePage && bytes(text) <= limit);
    const fixed = repairStyleKeys(text).trimEnd();
    // Only one redundant closing array/object pair is recoverable. Still
    // require a complete, strictly valid document with no trailing prose.
    try {
      parsed = readActionJson(fixed);
    } catch {
      check(fixed.endsWith(']}]}]}'));
      parsed = readActionJson(fixed.slice(0, -2));
      extraPair = fixed === text.trimEnd();
    }
    repaired = true;
  }
  object(parsed);
  check(
    Object.keys(parsed).length === 1 &&
      Array.isArray(parsed.actions) &&
      parsed.actions.length > 0 &&
      parsed.actions.length <= maxActions,
  );
  const actions = parsed.actions.map((action: unknown) => {
    object(action);
    return action;
  });
  if (open) check(actions.length === 1 && actions[0].op === 'createProject');
  if (extraPair && actions.length === 1 && actions[0].op === 'createProject') {
    // This recovery is never permission to create a project. Require an
    // exact match against the shared active network after native validation.
    check(
      scope?.activePage &&
        scope.targets.get(scope.activePage)?.project.manifest.title ===
          actions[0].title,
    );
    return { actions, standalone: false, colorsOnly: true };
  }
  // Indented closing fences were never eligible for automatic application.
  const standalone = !open && (!fenced || (fenced[0] === reply && !fenced[2]));
  return proposalFor(actions, scope, standalone, repaired);
}

// Both wire formats must pass the same target inference and review rules.
function proposalFor(
  actions: Row[],
  scope: AssistantScope | undefined,
  standalone: boolean,
  repaired: boolean,
) {
  if (scope?.activePage) {
    // A blank page with no target can be offered for the shared active
    // document. Inferred targets always need review, even with full access.
    const first = actions[0];
    if (
      !repaired &&
      actions.length === 1 &&
      first.op === 'newPage' &&
      Object.hasOwn(first, 'title') &&
      Object.keys(first).length === 2
    )
      return {
        actions: [{ ...first, page: scope.activePage }],
        standalone: false,
      };
    const diagram = reviewDiagram(actions, scope.activePage, repaired);
    if (diagram) return { actions: [diagram], standalone: false };
  }
  return { actions, standalone };
}

// Compile the whole response into validated immutable projects before enabling
// any approval. A single out-of-scope target invalidates the entire proposal.
export function assistantPlans(
  scope: AssistantScope,
  actions: unknown,
  makeId: () => string,
  now: string,
  allowDeletionReview = false,
): AssistantPlan[] {
  check(
    Array.isArray(actions) &&
      actions.length > 0 &&
      actions.length <= maxActions,
  );
  check(bytes(JSON.stringify(actions)) <= limit);
  const plans = new Map<Project, AssistantPlan>();
  const aliases = new Map<string, Map<string, string>>();
  let generatedNodes = 0;
  for (const action of actions) {
    object(action);
    const key = word(action.page),
      target = scope.targets.get(key);
    check(target);
    const { op, args } = workspaceFields(action);
    const { project, documentId } = target;
    const plan: AssistantPlan = plans.get(project) ?? {
      before: project,
      after: project,
      changes: [],
    };
    const current = plan.after,
      doc = current.documents.find((d) => d.id === documentId)!;
    const page = doc.pages.find((p) => p.id === target.page.id)!;
    check(page);
    const ids = aliases.get(key) ?? new Map(target.nodes);
    aliases.set(key, ids);
    function node(id: unknown) {
      const actual = ids.get(word(id));
      check(actual);
      return actual;
    }
    function layer() {
      const state = layerStates(page.layers);
      const value = page.layers.find((l) => state.get(l.id)?.editable);
      check(value);
      return value.id;
    }
    function edit(command: EditCommand) {
      return syncDiagramEdit(
        current,
        applyEdit(current, documentId, page.id, command, now),
        documentId,
        page.id,
      );
    }
    function alignment(id: string) {
      return resolveAppearance(
        page.nodes.find((n) => n.id === id)!,
        projectStyles(current),
      ).align;
    }
    let position: AssistantPlan['changes'][number]['position'];
    let preview = action;
    switch (op) {
      case 'deleteProject':
        // Trash is a separate, reversible storage action. Never mix it
        // with ordinary edits or encode it as an empty replacement.
        check(
          allowDeletionReview && target.wholeProject && actions.length === 1,
        );
        plan.deletion = true;
        break;
      case 'deleteDocument':
      case 'deletePage':
        check(
          allowDeletionReview &&
            (op !== 'deleteDocument' || target.wholeDocument),
        );
        plan.after = applyWorkbook(
          current,
          op === 'deleteDocument'
            ? { type: op, documentId }
            : { type: op, pageId: page.id },
          makeId,
          now,
        );
        plan.deletion = true;
        break;
      case 'deleteShape':
        check(allowDeletionReview);
        plan.after = edit({ type: 'delete', ids: [node(action.id)] });
        plan.deletion = true;
        break;
      case 'renameProject':
        check(target.wholeProject);
        plan.after = renameProject(current, word(action.title), now);
        break;
      case 'renameDocument':
      case 'newDocument':
      case 'newPage':
      case 'renamePage':
      case 'duplicatePage':
        check(op !== 'renameDocument' || target.wholeDocument);
        plan.after = applyWorkbook(
          current,
          { type: op, documentId, pageId: page.id, title: word(action.title) },
          makeId,
          now,
        );
        break;
      case 'diagram': {
        const { format, text } = action;
        if (format === 'json') {
          const generated = compileAssistantJson(
            action,
            title(action.title),
            makeId,
            now,
          );
          // Keep the provider's page-local aliases, but show the actual
          // coordinates and device captions that the reviewer would save.
          preview = {
            ...action,
            shapes: (action.shapes as Row[]).map((shape, i) => {
              const node = generated.page.nodes[i];
              const { x, y } = node.geometry;
              return {
                ...shape,
                x,
                y,
                ...(isNetworkDevice(node.kind) && {
                  style: {
                    ...(shape.style as Row),
                    labelPosition: 'below',
                    align: 'center',
                  },
                }),
              };
            }),
          };
          generatedNodes += generated.page.nodes.length;
          check(generatedNodes <= 1000);
          // Append a fully validated, isolated page only. No provider alias
          // can address an existing layer, shape or connection.
          const next = selectPage(
            synchronizeIndexes({
              ...current,
              manifest: {
                ...current.manifest,
                requiredFeatures: [
                  ...new Set([
                    ...current.manifest.requiredFeatures,
                    ...generated.requiredFeatures,
                  ]),
                ],
              },
              documents: current.documents.map((d) =>
                d === doc ? { ...d, pages: [...d.pages, generated.page] } : d,
              ),
            }),
            documentId,
            generated.page.id,
          );
          check(activePageId(next) === generated.page.id);
          validateProject(next);
          plan.after = next;
          break;
        }
        check(
          (format === 'dot' || format === 'md' || format === 'mmd') &&
            typeof text === 'string',
        );
        plan.after = applyDiagramChange(
          selectPage(current, documentId, page.id),
          {
            destination: 'new',
            pageId: page.id,
            title: word(action.title),
            source: { format, text },
            remember: true,
          },
          makeId,
          now,
        );
        break;
      }
      case 'shape': {
        const id = word(action.id),
          kind = word(action.kind);
        check(
          /^s[0-9]{1,3}$/.test(id) &&
            !ids.has(id) &&
            isShapeKind(kind) &&
            !['artwork', 'freehand', 'data-chart'].includes(kind),
        );
        const next = makeId();
        plan.after = edit({
          type: 'insert',
          id: next,
          layerId: layer(),
          kind,
          position: { x: coordinate(action.x), y: coordinate(action.y) },
          text: word(action.text),
          snap: false,
        });
        if (isNetworkDevice(kind)) {
          plan.after = applyEdit(
            plan.after,
            documentId,
            page.id,
            {
              type: 'format',
              ids: [next],
              patch: { labelPosition: 'below', align: 'center' },
            },
            now,
          );
        }
        ids.set(id, next);
        break;
      }
      case 'connect':
        plan.after = edit({
          type: 'connect',
          id: makeId(),
          sourceId: node(action.from),
          targetId: node(action.to),
          options: { ...DEFAULT_CONNECTION, label: word(action.label) },
          layerId: layer(),
        });
        break;
      case 'label': {
        const id = node(action.id),
          n = page.nodes.find((n) => n.id === id)!;
        check(n.kind !== 'table' && n.kind !== DATA_CHART_KIND);
        const value = rewrite(
          readRichText(n) ??
            fromPlainText(
              typeof n.content.text === 'string' ? n.content.text : '',
              alignment(id),
            ),
          word(action.text),
        );
        if (!value) continue;
        plan.after = edit({ type: 'richText', id, value });
        break;
      }
      case 'cell': {
        const id = node(action.id),
          row = coordinate(action.row) - 1,
          column = coordinate(action.column) - 1;
        const region = readTextRegions(page.nodes.find((n) => n.id === id)!);
        check(
          region?.type === 'table' &&
            Number.isInteger(row) &&
            Number.isInteger(column) &&
            region.cells[row]?.[column] !== undefined &&
            !region.formulas,
        );
        const anchor = tableCellAnchor(region, row, column);
        check(anchor.row === row && anchor.column === column);
        const value = rewrite(
          region.cellRichText?.[row][column] ??
            fromPlainText(region.cells[row][column], alignment(id)),
          word(action.text),
        );
        if (!value) continue;
        plan.after = edit({
          type: 'regionText',
          id,
          target: { type: 'table-cell', row, column },
          value,
        });
        break;
      }
      case 'move':
        plan.after = edit({
          type: 'move',
          ids: [node(action.id)],
          delta: { x: coordinate(action.dx), y: coordinate(action.dy) },
          snap: false,
          spacing: 1,
        });
        break;
      case 'color': {
        const color = (value: unknown) => {
          const hex = word(value);
          check(/^#[a-fA-F0-9]{6}$/.test(hex));
          return hex;
        };
        const edge = target.connections.get(word(action.id));
        if (edge) {
          plan.after = edit({
            type: 'format',
            ids: [edge],
            patch: { stroke: color(action.stroke) },
          });
          break;
        }
        const id = node(action.id);
        const item = page.nodes.find((n) => n.id === id);
        check(
          item && !['text', 'line', 'arrow', 'freehand'].includes(item.kind),
        );
        plan.after = edit({
          type: 'format',
          ids: [id],
          patch: {
            fill: color(action.fill),
            ...(Object.hasOwn(action, 'stroke') && {
              stroke: color(action.stroke),
            }),
          },
        });
        break;
      }
      case 'stack': {
        const { position: value } = action;
        check(
          value === 'front' ||
            value === 'back' ||
            value === 'forward' ||
            value === 'backward',
        );
        position = value;
        plan.after = edit({
          type: 'stack',
          ids: [node(action.id)],
          action: position,
        });
        break;
      }
      case 'tidy': {
        const geometries = tidyGeometries(buildScene(page), [...ids.values()]);
        check(Object.keys(geometries).length > 0);
        plan.after = edit({ type: 'transform', geometries });
        break;
      }
    }
    if (plan.after === current && op !== 'deleteProject') continue;
    if (
      (op === 'label' || op === 'cell') &&
      /^[\s\p{Default_Ignorable_Code_Point}\p{Cc}]*$/u.test(word(action.text))
    )
      plan.deletion = true;
    const involved = [action.id, action.from, action.to].flatMap<{
      id: string;
      text: string;
    }>((alias) => {
      if (typeof alias !== 'string') return [];
      const edgeId = target.connections.get(alias);
      if (edgeId) {
        const edge = page.connections.find((c) => c.id === edgeId);
        check(edge);
        return [
          {
            id: alias,
            kind: 'connection',
            text: readConnection(edge).label,
            stroke: resolveAppearance(
              edge,
              projectStyles(current),
              CONNECTION_KEY,
            ).stroke,
          },
        ];
      }
      const item = page.nodes.find((n) => n.id === ids.get(alias));
      if (!item) return [];
      const { x, y } = item.geometry;
      const regions = readTextRegions(item);
      const old =
        regions?.type === 'table'
          ? op === 'cell'
            ? regions.cells[Number(action.row) - 1][Number(action.column) - 1]
            : regions.cells[0][0]
          : String(item.content.text ?? '').slice(0, 4096);
      const before = { id: alias, kind: item.kind, x, y, text: old };
      if (op !== 'color') return [before];
      const { fill, stroke } = resolveAppearance(item, projectStyles(current));
      return [{ ...before, fill, stroke }];
    });
    plan.changes.push({
      op,
      pageId: page.id,
      documentId: doc.id,
      page: page.title,
      document: doc.title,
      summary: changeSummary(op, action, involved),
      position,
      details: JSON.stringify(
        {
          op,
          page: key,
          ...(involved.length ? { before: involved } : {}),
          ...Object.fromEntries(args.map((k) => [k, preview[k]])),
        },
        null,
        2,
      ),
    });
    plans.set(project, plan);
  }
  // A model can also build a network as separate shape/connect actions.
  // Reflow only a previously empty page and respect explicit positioning edits.
  for (const [key, ids] of aliases) {
    const target = scope.targets.get(key)!;
    const plan = plans.get(target.project);
    if (
      !plan ||
      target.page.nodes.length ||
      target.page.connections.length ||
      !ids.size
    )
      continue;
    const changes = plan.changes.filter((c) => c.pageId === target.page.id);
    if (
      !changes.every(
        (c) => c.op === 'shape' || c.op === 'connect' || c.op === 'color',
      )
    )
      continue;
    const page = plan.after.documents
      .find((d) => d.id === target.documentId)
      ?.pages.find((p) => p.id === target.page.id);
    if (!page || !page.nodes.some((n) => isNetworkDevice(n.kind))) continue;
    const arranged = arrangeAssistantNetwork(page);
    const moved = arranged.nodes.filter(
      (n, i) => n.geometry !== page.nodes[i].geometry,
    );
    if (!moved.length) continue;
    const geometries = Object.fromEntries(moved.map((n) => [n.id, n.geometry]));
    plan.after = applyEdit(
      plan.after,
      target.documentId,
      page.id,
      { type: 'transform', geometries },
      now,
    );
    for (const change of changes) {
      if (change.op !== 'shape') continue;
      const details = JSON.parse(change.details);
      const geometry = geometries[ids.get(details.id)!];
      if (geometry)
        change.details = JSON.stringify(
          {
            ...details,
            x: geometry.x + geometry.width / 2,
            y: geometry.y + geometry.height / 2,
          },
          null,
          2,
        );
    }
  }
  return [...plans.values()];
}

// Describe validated commands using the same pre-edit values as the detailed
// review. Never trust a provider-supplied description of the proposed change.
function changeSummary(
  op: AssistantOperation,
  action: Row,
  involved: { id: string; text: string }[],
) {
  const name = (id: unknown) =>
    involved.find((item) => item.id === id)?.text.trim() || String(id);
  switch (op) {
    case 'shape':
      return String(action.text).trim() || String(action.id);
    case 'connect':
      return [name(action.from) + ' → ' + name(action.to), action.label]
        .filter(Boolean)
        .join(' · ');
    case 'cell':
    case 'label': {
      const cell =
        op === 'cell' ? '[' + action.row + ', ' + action.column + '] ' : '';
      return cell + (involved[0]?.text || '“”') + ' → ' + (action.text || '“”');
    }
    case 'move':
      return name(action.id) + ' · Δx ' + action.dx + ', Δy ' + action.dy;
    case 'color':
      return (
        name(action.id) +
        ' → ' +
        [action.fill, action.stroke].filter(Boolean).join(' / ')
      );
    case 'deleteShape':
    case 'stack':
      return name(action.id);
    case 'deleteDocument':
    case 'deleteProject':
    case 'deletePage':
    case 'tidy':
      return '';
    default:
      return String(action.title).trim();
  }
}

// A generated project starts from native constructors only. All document, layer,
// graph and project identifiers are local. Never import model-provided archives.
export function assistantProject(
  proposal: unknown,
  makeId: () => string,
  now: string,
): Project {
  object(proposal);
  check(
    bytes(JSON.stringify(proposal)) <= limit &&
      Object.keys(proposal).length === 3 &&
      proposal.op === 'createProject' &&
      Array.isArray(proposal.documents) &&
      proposal.documents.length > 0 &&
      proposal.documents.length <= 12,
  );
  const project = createProject(title(proposal.title), makeId, now);
  const required = new Set(project.manifest.requiredFeatures);
  let count = 0,
    nodes = 0;
  project.documents = proposal.documents.map((doc: unknown) => {
    object(doc);
    check(
      Object.keys(doc).length === 2 &&
        Array.isArray(doc.pages) &&
        doc.pages.length > 0,
    );
    const document = createProject(title(doc.title), makeId, now).documents[0];
    document.pages = doc.pages.map((item: unknown) => {
      object(item);
      const { format, text } = item;
      check(++count <= 32);
      if (format === 'json') {
        check(
          Object.keys(item).length === nativePageFields.length &&
            nativePageFields.every((name) => Object.hasOwn(item, name)),
        );
        const generated = compileAssistantJson(
          item,
          title(item.title),
          makeId,
          now,
        );
        nodes += generated.page.nodes.length;
        check(nodes <= 1000);
        for (const feature of generated.requiredFeatures) required.add(feature);
        return generated.page;
      }
      check(
        Object.keys(item).length === 3 &&
          typeof text === 'string' &&
          (format === 'dot' || format === 'md' || format === 'mmd'),
      );
      const generated = compileAssistantPage(
        { format, text },
        title(item.title),
        makeId,
        now,
      );
      const page = generated.documents[0].pages[0];
      nodes += page.nodes.length;
      check(nodes <= 1000);
      for (const feature of generated.manifest.requiredFeatures)
        required.add(feature);
      return page;
    });
    return document;
  });
  project.manifest.requiredFeatures = [...required];
  const result = synchronizeIndexes(project);
  validateProject(result);
  return result;
}
