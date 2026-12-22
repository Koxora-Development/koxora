import { expect, it } from 'vitest';
import { createProject } from '@koxora/project';
import { resolveDrop, type LibraryRow } from './library-batch';
import { treeDrop } from './tree-drop';

function row(
  kind: LibraryRow['kind'],
  id: string,
  projectId = id,
  parent?: string,
): LibraryRow {
  return { kind, id, projectId, parent, title: id };
}
const a = row('project', 'a'),
  b = row('project', 'b');
const doc = row('document', 'doc', 'a', 'a'),
  other = row('document', 'doc', 'b', 'b');
const page = row('page', 'page', 'a', 'doc'),
  copy = row('page', 'page', 'b', 'doc');

it('places the line after all descendants of an expanded branch', () => {
  const tree = [a, doc, page, b, other, copy];
  expect(treeDrop(tree, [a], b, 0.9)).toMatchObject({
    key: 'b:page',
    index: 1,
    edge: 'after',
  });
  expect(treeDrop(tree, [b], a, 0.1)).toMatchObject({
    key: 'a',
    index: 0,
    edge: 'before',
  });
  expect(treeDrop(tree, [doc], other, 0.9)).toMatchObject({
    key: 'b:page',
    id: 'b',
    index: 1,
  });
  expect(treeDrop(tree, [page], copy, 0.1)).toMatchObject({
    id: 'b',
    documentId: 'doc',
    index: 0,
  });
  expect(treeDrop(tree, [page], other, 0.5)).toMatchObject({
    id: 'b',
    documentId: 'doc',
    edge: 'inside',
  });
});

it('ignores foreign drags, self drops, mixed kinds, mixed workbooks and unchanged gaps', () => {
  const tree = [a, doc, page, b, other, copy];
  for (const items of [[], [copy], [a, doc], [page, copy], [page, doc]]) {
    expect(treeDrop(tree, items, copy, 0.1)).toBeNull();
  }
  expect(treeDrop(tree, [a], b, 0.1)).toBeNull();
  expect(treeDrop(tree, [b], a, 0.9)).toBeNull();
  expect(treeDrop(tree, [doc], page, 0.5)).toBeNull();
});

it('pins the visible destination and rejects changed or substituted projects before writing', async () => {
  const project = createProject(
    'Example',
    () => crypto.randomUUID(),
    '2026-12-22T00:00:00.000Z',
  );
  const id = project.manifest.projectId;
  const load = async () => ({ project, token: 'v2' });
  const request = { rows: [page], drop: { id } };
  expect(await resolveDrop(request, load)).toMatchObject({
    operation: 'move',
    documentId: project.documents[0].id,
  });
  for (const drop of [
    { id, revision: 'v1' },
    { id, updatedAt: 'older' },
    { id: 'other' },
  ])
    await expect(resolveDrop({ ...request, drop }, load)).rejects.toMatchObject(
      { code: 'conflict' },
    );
});
