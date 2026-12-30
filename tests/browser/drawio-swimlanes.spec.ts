import { readFileSync } from 'node:fs';
import {
  buildScene,
  readTextRegions,
  swimlaneContents,
} from '../../packages/editor-core/src/index';
import { SWIMLANES_FEATURE } from '../../packages/project/src/index';
import { expect, test } from './download-test';
import {
  confirm,
  download,
  load,
  open,
  packed,
  waitForOffline,
} from './drawio-helpers';

const sample = readFileSync('docs/examples/process-lanes.drawio', 'utf8');
const option = { name: 'Use editable swimlanes on all pages' };

test('review both lane directions offline and reopen editable steps with their cross-lane flow', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await waitForOffline(page);
  await context.setOffline(true);
  const dialog = await open(page);
  const mixed = sample.replace(
    /<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/,
    packed,
  );
  await load(page, mixed);
  const count = dialog
    .locator('.drawio-count')
    .filter({ hasText: 'Editable swimlanes' })
    .locator('b');
  const search = dialog.getByRole('searchbox');
  const rows = dialog.locator('.drawio-locate');
  await expect(dialog.getByRole('checkbox', option)).toBeChecked();
  await expect(count).toHaveText('2');
  await search.fill('Horizontal swimlane');
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: 'Support' }).press('Enter');
  await expect(dialog.locator('rect.source-highlight')).toHaveCount(1);
  await dialog.getByRole('combobox').selectOption('1');
  await expect(count).toHaveText('2');
  await search.fill('Vertical swimlane');
  await expect(rows).toHaveCount(2);
  await search.fill('Container');
  await expect(rows).toHaveCount(1);
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);

  const project = await download(page);
  expect(project.manifest.requiredFeatures).toContain(SWIMLANES_FEATURE);
  const [service, review] = project.documents[0].pages;
  expect([service.title, review.title]).toEqual(['Service', 'Review']);
  const scene = buildScene(service);
  const named = (label: string) =>
    scene.nodes.find((node) => node.label === label)!;
  const support = named('Support');
  const delivery = named('Delivery');
  const check = named('Check details');
  const reply = named('Send reply');
  expect([support.kind, delivery.kind]).toEqual([
    'swimlane-horizontal',
    'swimlane-horizontal',
  ]);
  expect(swimlaneContents(scene, support.id).sort()).toEqual(
    [named('Log request').id, check.id].sort(),
  );
  expect(swimlaneContents(scene, delivery.id)).toEqual([reply.id]);
  const handoff = service.connections.find(
    (edge) => edge.targetId === reply.id,
  )!;
  expect(handoff.sourceId).toBe(check.id);
  // The handoff crosses both backgrounds. The intake stays in Support.
  expect(scene.connections).toHaveLength(2);
  for (const edge of scene.connections) {
    expect(edge.paintOrder).toBeGreaterThan(support.paintOrder);
    if (edge.id === handoff.id)
      expect(edge.paintOrder).toBeGreaterThan(delivery.paintOrder);
  }
  for (const text of ['Plan', 'Release'])
    expect(review.nodes.find((node) => node.content.text === text)?.kind).toBe(
      'swimlane-vertical',
    );
  expect(review.nodes.filter((node) => node.kind === 'container')).toHaveLength(
    1,
  );

  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  const reopened = (await download(page)).documents[0].pages;
  expect(reopened[0].nodes).toEqual(service.nodes);
  expect(reopened[0].connections).toEqual(service.connections);
  expect(reopened[1].nodes).toEqual(review.nodes);
});

test('keep containers across the file, then append editable lanes and undo just that import', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  const dialog = await open(page);
  await load(page, sample);
  const toggle = dialog.getByRole('checkbox', option);
  const pages = dialog.getByRole('combobox');
  await pages.selectOption('1');
  await toggle.press('Space');
  await expect(toggle).not.toBeChecked();
  await expect(pages).toHaveValue('1');
  await expect(dialog.locator('[data-swimlane-header]')).toHaveCount(0);
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const before = await download(page);
  expect(before.manifest.requiredFeatures).not.toContain(SWIMLANES_FEATURE);
  expect(
    before.documents[0].pages.map(
      (sheet) => sheet.nodes.filter((node) => node.kind === 'container').length,
    ),
  ).toEqual([2, 3]);

  await open(page);
  await load(page, sample);
  await expect(toggle).toBeChecked();
  await dialog
    .getByRole('button', { name: /Append all pages to / })
    .press('Enter');
  const tabs = page.locator('.workbook-sheet-tabs [role=tab]');
  await expect(tabs).toHaveCount(4);
  const appended = await download(page);
  expect(appended.manifest.requiredFeatures).toContain(SWIMLANES_FEATURE);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tabs).toHaveCount(2);
  const undone = await download(page);
  expect(undone.manifest.requiredFeatures).not.toContain(SWIMLANES_FEATURE);
  expect(undone.documents[0].pages).toEqual(before.documents[0].pages);
});

test('keep hidden and locked steps protected when changing both import options', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const single = sample
    .match(/<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/)![0]
    .replace('id="support"', 'id="support" visible="0"')
    .replace('id="delivery"', 'id="delivery" locked="1"')
    .replace(
      'rounded=1;strokeColor=#18725c',
      'shape=mxgraph.networks.router;strokeColor=#18725c',
    );
  await load(page, single);
  const toggle = dialog.getByRole('checkbox', option);
  const iso = dialog.getByRole('radio', { name: 'Isometric where available' });
  await iso.press('Space');
  await toggle.press('Space');
  await expect(iso).toBeChecked();
  await expect(dialog.locator('.drawio-locate')).toContainText([
    'Container',
    'Isometric router',
  ]);
  await toggle.press('Space');
  await expect(toggle).toBeFocused();
  await expect(dialog.locator('.drawio-locate')).toContainText([
    'Horizontal swimlane',
    'Isometric router',
  ]);
  await expect(dialog).not.toContainText('Log request');
  await expect(dialog).not.toContainText('Support');
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const drawing = (await download(page)).documents[0].pages[0];
  const scene = buildScene(drawing);
  expect(scene.nodes.map((node) => node.kind)).toEqual([
    'swimlane-horizontal',
    'isometric-router',
  ]);
  expect(scene.nodes.every((node) => !node.editable)).toBe(true);
  const hidden = drawing.layers.find((layer) => !layer.visible)!;
  expect(
    drawing.nodes.filter((node) => node.layerId === hidden.id),
  ).toHaveLength(3);
});

test('paint nested lanes above the pool and their shared arrows above locked lanes', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const nested = sample
    .match(/<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/)![0]
    .replaceAll('parent="1"', 'parent="pool"')
    .replace(
      '<mxCell id="support"',
      `<mxCell id="pool" parent="1" vertex="1" value="&lt;b&gt;Pool&lt;/b&gt;" style="swimlane;childLayout=stackLayout;html=1;startSize=40;fillColor=#ffd0df;">
      <mxGeometry width="900" height="460" as="geometry"/>
    </mxCell><mxCell id="support" locked="1"`,
    );
  await load(page, nested);
  await expect(dialog.locator('[data-swimlane-header]')).toHaveCount(2);
  await expect(dialog.locator('.drawio-locate').first()).toContainText('Pool');
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.locator('.interactive-canvas [data-swimlane-header]'),
  ).toHaveCount(2);
  const drawing = (await download(page)).documents[0].pages[0];
  const pool = drawing.nodes.find((node) => node.kind === 'container')!;
  expect(readTextRegions(pool)).toMatchObject({
    type: 'container',
    title: 'Pool',
    titleRichText: {
      paragraphs: [{ runs: [{ text: 'Pool', style: { fontWeight: 700 } }] }],
    },
  });
  const scene = buildScene(drawing);
  const [base, support, delivery] = [
    pool.id,
    ...drawing.nodes
      .filter((node) => node.kind === 'swimlane-horizontal')
      .map((node) => node.id),
  ].map((id) => scene.nodes.find((node) => node.id === id)!);
  expect(support.paintOrder).toBeGreaterThan(base.paintOrder);
  expect(delivery.paintOrder).toBeGreaterThan(base.paintOrder);
  expect(support.editable).toBe(false);
  expect(delivery.editable).toBe(true);
  const handoff = drawing.connections.find(
    (edge) =>
      edge.targetId ===
      drawing.nodes.find((node) => node.content.text === 'Send reply')!.id,
  )!;
  const line = scene.connections.find((edge) => edge.id === handoff.id)!;
  expect(line.paintOrder).toBeGreaterThan(
    Math.max(support.paintOrder, delivery.paintOrder),
  );
  expect(line.editable).toBe(false);
  expect(
    drawing.layers.find((layer) => layer.id === handoff.layerId)?.parentId,
  ).toBe(pool.layerId);
});
