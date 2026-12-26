import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { exportProject, importProject } from '@koxora/project';
import { parseSql, sqlText, sqlLimit } from './sql-ddl';
import { buildScene } from './scene';
import { exportSql, importSql } from './sql-schema';
import { pageCode, applyPageCode } from './page-code';
const school = readFileSync(
  new URL('../../../docs/examples/enrollment.sql', import.meta.url),
  'utf8',
);
const now = '2026-12-26T00:00:00.000Z',
  id = () => crypto.randomUUID();
it('round trips a many-to-many schema, a composite key and a quoted forward reference through native files', async () => {
  const tables = parseSql(school);
  expect(tables[0].primary).toEqual(['campus_id', 'student_id', 'course_id']);
  expect(tables[1].columns[0].nullable).toBe(false);
  expect(tables[2].columns[2]).toMatchObject({
    type: 'DECIMAL(8,2)',
    nullable: true,
  });
  expect(parseSql(sqlText(tables))).toEqual(tables);
  const project = importSql(school, 'Enrollment', id, now);
  const reopened = await importProject(await exportProject(project));
  const page = reopened.documents[0].pages[0];
  expect(page.nodes.map((n) => n.kind)).toEqual(['table', 'table', 'table']);
  expect(page.connections).toHaveLength(2);
  expect(parseSql(exportSql(page))).toEqual(tables);
});
it('follows renamed columns and tables and a modified relationship by stable local column ID', () => {
  const p = importSql(
    'CREATE TABLE parent (id int primary key, other int unique); CREATE TABLE child (k int references parent(id));',
    'Names',
    id,
    now,
  );
  const doc = p.documents[0],
    base = pageCode(doc.pages[0]),
    json = JSON.parse(base.text);
  json.shapes[0].regions.cells[0][0] = 'New parent';
  json.shapes[0].regions.cells[2][0] = 'new key';
  json.connections[0].label = 'C1 → C2';
  const page = applyPageCode(p, doc.id, base, JSON.stringify(json), id, now)
    .code.page;
  expect(exportSql(page)).toContain('REFERENCES "New parent" ("new key")');
  page.layers[0].visible = false;
  expect(() => exportSql(page)).toThrow('diagram');
});
it('rejects unknown statements, invalid keys and unsafe conversion as a unit', () => {
  for (const bad of [
    '',
    school + 'DROP TABLE course;',
    'SELECT 1;',
    'CREATE TABLE a(x INT DEFAULT 1);',
    'CREATE TABLE x(id INT NOT NULL NULL);',
    'CREATE TABLE x("x" INT, X INT);',
    'CREATE TABLE x(a INT REFERENCES lost(id));',
    'CREATE TABLE x(x INT UNIQUE,UNIQUE(x));',
    'CREATE TABLE x(x INT,y INT, PRIMARY KEY(x,y));CREATE TABLE y(y INT REFERENCES x(x));',
    'CREATE TABLE x(x INT, y INT,PRIMARY KEY(y,y));',
    'CREATE TABLE x(a VARCHAR(65536));',
    'CREATE TABLE x(a DECIMAL(2,3));',
    'CREATE TABLE "x; DROP" (a TEXT);',
    'CREATE TABLE x(a INT); INSERT INTO x VALUES(1);',
    ' '.repeat(sqlLimit + 1),
  ])
    expect(() => parseSql(bad)).toThrow();
});
it('separates parallel relationship labels and checks actual arrowhead direction', () => {
  const p = importSql(
    'CREATE TABLE people(id INTEGER PRIMARY KEY); CREATE TABLE article(creator INTEGER REFERENCES people(id),editor INTEGER REFERENCES people(id));',
    'Articles',
    id,
    now,
  );
  const doc = p.documents[0],
    base = pageCode(doc.pages[0]),
    json = JSON.parse(base.text);
  const [first, second] = doc.pages[0].connections;
  expect(first.waypoints).not.toEqual(second.waypoints);
  Object.assign(json.connections[0], {
    sourceMarker: 'arrow',
    targetMarker: 'none',
  });
  const page = applyPageCode(p, doc.id, base, JSON.stringify(json), id, now)
    .code.page;
  expect(() => exportSql(page)).toThrow('reference');
});
it('keeps normalized composite unique constraints inside the token budget', () => {
  const columns = Array.from({ length: 19 }, (_, i) => 'c' + i);
  const sql = Array.from(
    { length: 24 },
    (_, i) =>
      'CREATE TABLE t' +
      i +
      ' (' +
      [
        ...columns.map((name, j) => name + ' INT' + (j < 4 ? ' UNIQUE' : '')),
        ...Array.from(
          { length: 15 },
          (_, j) =>
            'UNIQUE (' +
            [...columns.slice(j), ...columns.slice(0, j)].join(',') +
            ')',
        ),
      ].join(',') +
      ');',
  ).join('\n');
  const tables = parseSql(sql);
  expect(parseSql(sqlText(tables))).toEqual(tables);
});

it('locates an invalid type and routes the relationship label away from a middle table', () => {
  expect(() => parseSql('CREATE TABLE t(\n id\n FLOAT\n);')).toThrowError(
    expect.objectContaining({ line: 3 }),
  );
  const p = importSql(
    'CREATE TABLE a(id INT REFERENCES c(id));CREATE TABLE b(id INT);CREATE TABLE c(id INT PRIMARY KEY);CREATE TABLE d(id INT);CREATE TABLE e(id INT);',
    'References',
    id,
    now,
  );
  const page = p.documents[0].pages[0];
  const { labelPoint } = buildScene(page).connections[0];
  expect(labelPoint.y).toBeLessThan(page.nodes[1].geometry.y);
});
