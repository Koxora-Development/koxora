import { separateRelations } from './diagram-text';
import { createProject, validateProject, type Page } from '@koxora/project';
import { applyPageCode, pageCode } from './page-code';
import { buildScene } from './scene';
import { fitBounds } from './viewport';
import { readTextRegions } from './text-regions';
import { readConnection, connectionPath } from './connections';
import { layerStates, shapeCenter } from './shapes';
import { parseSql, requireSql, sqlText, type SqlTable } from './sql-ddl';

const headers = ['SQL', 'PK / UK', 'ID'];
const code = (index: number) => 'C' + (index + 1);
const keyPosition = (key: string[], column: string, prefix: string) =>
  key.includes(column) ? [prefix + '.' + (key.indexOf(column) + 1)] : [];

export function importSql(
  input: string,
  title: string | undefined,
  id: () => string,
  now: string,
) {
  const tables = parseSql(input);
  const project = createProject(title ?? tables[0].name, id, now),
    doc = project.documents[0],
    base = pageCode(doc.pages[0]);
  const json = JSON.parse(base.text),
    layer = json.layers[0].id;
  const byName = new Map(tables.map((t, i) => [t.name, i]));
  const alias = (table: SqlTable) => 'table' + byName.get(table.name);
  const ids = (table: SqlTable, columns: string[]) =>
    columns
      .map((name) => code(table.columns.findIndex((c) => c.name === name)))
      .join(',');
  const across = Math.ceil(Math.sqrt(tables.length));
  let y = 0,
    bottom = 0;
  tables.forEach((table, i) => {
    const cells = [
      [table.name, ...headers],
      ...table.columns.map((c, index) => [
        c.name,
        c.type + (c.nullable ? '' : ' NOT NULL'),
        [
          ...keyPosition(table.primary, c.name, 'PK'),
          ...table.unique.flatMap((k, j) =>
            keyPosition(k, c.name, 'UK' + (j + 1)),
          ),
        ].join(' '),
        code(index),
      ]),
    ];
    const columnWidths = [225, 230, 128, 64];
    const rowHeights = cells.map(
      (row) =>
        22 +
        22 *
          Math.max(
            ...row.map((cell, j) =>
              Math.ceil((cell.length * 10) / (columnWidths[j] - 26)),
            ),
          ),
    );
    const height = rowHeights.reduce((n, h) => n + h, 0);
    if (i % across === 0) y = bottom;
    bottom = Math.max(bottom, y + 175 + height);
    json.shapes.push({
      id: alias(table),
      kind: 'table',
      layer,
      x: (i % across) * 925,
      y,
      width: columnWidths.reduce((n, w) => n + w, 0),
      height,
      regions: {
        type: 'table',
        version: 1,
        headerRow: true,
        cells,
        columnWidths,
        rowHeights,
      },
    });
    for (const ref of table.references) {
      const target = tables[byName.get(ref.table)!];
      json.connections.push({
        id: 'fk' + json.connections.length,
        layer,
        from: { shape: alias(table) },
        to: { shape: alias(target) },
        arrow: true,
        label: ids(table, ref.columns) + ' → ' + ids(target, ref.target),
      });
    }
  });
  const result = applyPageCode(
    project,
    doc.id,
    base,
    JSON.stringify(json),
    id,
    now,
  ).next;
  const page = result.documents[0].pages[0];
  const positions = new Map(page.nodes.map((node, i) => [node.id, i]));
  separateRelations(page, {
    links: page.connections.map((edge) => ({
      from: positions.get(edge.sourceId!)!,
      to: positions.get(edge.targetId!)!,
      label: readConnection(edge).label,
    })),
  });
  routeLabels(page);
  const camera = fitBounds(buildScene(page).bounds, {
    width: 930,
    height: 620,
  });
  page.viewport = { ...camera, zoom: Math.min(camera.zoom, 1) };
  validateProject(result);
  // Refuse the conversion if any native field was normalized away.
  requireSql(exportSql(page) === sqlText(tables), 'diagram');
  return result;
}

// Keep the two editable bend handles, testing the actual path midpoint.
function routeLabels(page: Page) {
  const nodes = new Map(page.nodes.map((node) => [node.id, node]));
  const occupied = page.nodes.map((node) => node.geometry);
  for (const edge of page.connections) {
    const a = nodes.get(edge.sourceId!)!,
      b = nodes.get(edge.targetId!)!;
    const start = shapeCenter(a.geometry),
      end = shapeCenter(b.geometry);
    const options = readConnection(edge);
    const w = Math.min(265, options.label.length * 11 + 24),
      h = 40 + Math.floor(options.label.length / 20) * 22;
    function reserve(points: { x: number; y: number }[]) {
      const { x, y } = connectionPath(a, b, options, points).labelPoint;
      if (
        occupied.some(
          (box) =>
            x + w / 2 > box.x &&
            x - w / 2 < box.x + box.width &&
            y + h / 2 > box.y &&
            y - h / 2 < box.y + box.height,
        )
      )
        return false;
      occupied.push({
        ...a.geometry,
        x: x - w / 2,
        y: y - h / 2,
        width: w,
        height: h,
      });
      edge.waypoints = points;
      return true;
    }
    if (reserve(edge.waypoints)) continue;
    const top = Math.min(a.geometry.y, b.geometry.y),
      left = Math.min(a.geometry.x, b.geometry.x);
    const bottom = Math.max(
      a.geometry.y + a.geometry.height,
      b.geometry.y + b.geometry.height,
    );
    const right = Math.max(
      a.geometry.x + a.geometry.width,
      b.geometry.x + b.geometry.width,
    );
    for (let offset = 0; offset < 24; offset++) {
      const y =
        offset % 2 === 0
          ? top - 85 - offset * 45
          : bottom + 85 + (offset - 1) * 45;
      const x =
        offset % 2 === 0
          ? left - 139 - offset * 140
          : right + 139 + (offset - 1) * 140;
      if (
        start.x !== end.x &&
        reserve([
          { x: start.x, y },
          { x: end.x, y },
        ])
      )
        break;
      if (
        start.y !== end.y &&
        reserve([
          { x, y: start.y },
          { x, y: end.y },
        ])
      )
        break;
    }
  }
}

function readTable(node: Page['nodes'][number]) {
  const regions = readTextRegions(node);
  requireSql(
    node.kind === 'table' &&
      regions?.type === 'table' &&
      regions.headerRow &&
      !regions.formulas &&
      !regions.merges?.length &&
      regions.cells[0].length === 4 &&
      headers.every((h, i) => regions.cells[0][i + 1] === h),
    'diagram',
  );
  const keys = new Map<number, Map<number, string>>();
  const columns = new Map<string, string>();
  const table: SqlTable = {
    name: regions.cells[0][0],
    columns: [],
    primary: [],
    unique: [],
    references: [],
  };
  for (const [name, declaration, tags, id] of regions.cells.slice(1)) {
    requireSql(/^C[1-9]\d?$/u.test(id) && !columns.has(id), 'key');
    columns.set(id, name);
    const nullable = !declaration.endsWith(' NOT NULL');
    table.columns.push({
      name,
      type: nullable ? declaration : declaration.slice(0, -9),
      nullable,
    });
    if (!tags) continue;
    for (const tag of tags.split(' ')) {
      const match = /^(?:PK|UK([1-9]\d?))\.([1-9]\d?)$/u.exec(tag);
      requireSql(match, 'key');
      const group = Number(match[1] ?? 0),
        position = Number(match[2]);
      const list = keys.get(group) ?? new Map<number, string>();
      requireSql(!list.has(position), 'key');
      list.set(position, name);
      keys.set(group, list);
    }
  }
  for (const [group, list] of [...keys].sort(([a], [b]) => a - b)) {
    const colNames = Array.from({ length: list.size }, (_, i) => {
      const name = list.get(i + 1);
      requireSql(name, 'key');
      return name;
    });
    if (!group) table.primary = colNames;
    else table.unique.push(colNames);
  }
  return {
    table,
    resolve: (list: string) =>
      list.split(',').map((id) => {
        const column = columns.get(id);
        requireSql(column, 'reference');
        return column;
      }),
  };
}

export function exportSql(page: Page) {
  const layers = layerStates(page.layers);
  requireSql(
    page.nodes.length &&
      page.nodes.length <= 24 &&
      page.connections.length <= 48 &&
      [...page.nodes, ...page.connections].every(
        (item) => layers.get(item.layerId)?.visible,
      ),
    'diagram',
  );
  const tables = new Map(page.nodes.map((node) => [node.id, readTable(node)]));
  for (const edge of page.connections) {
    const from = edge.sourceId && tables.get(edge.sourceId),
      to = edge.targetId && tables.get(edge.targetId);
    const options = readConnection(edge);
    const start =
      options.sourceMarker ?? (options.startArrow ? 'arrow' : 'none');
    const end = options.targetMarker ?? (options.arrow ? 'arrow' : 'none');
    const link =
      /^(C[1-9]\d?(?:,C[1-9]\d?)*) → (C[1-9]\d?(?:,C[1-9]\d?)*)$/u.exec(
        options.label,
      );
    requireSql(
      from &&
        to &&
        link &&
        start === 'none' &&
        (end === 'arrow' || end === 'open-arrow'),
      'reference',
    );
    from.table.references.push({
      columns: from.resolve(link[1]),
      table: to.table.name,
      target: to.resolve(link[2]),
    });
  }
  return sqlText([...tables.values()].map(({ table }) => table));
}
