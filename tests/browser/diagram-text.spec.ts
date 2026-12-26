import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { importProject } from '../../packages/project/src/index';

const openImport = async (page: Page) => {
  await activateOfficeMenu(page, 'File', 'Import', 'Diagram from text…');
  const dialog = page.getByRole('dialog', { name: 'Import diagram from text' });
  await expect(dialog).toBeVisible();
  return dialog;
};
async function save(page: Page, format: string) {
  await activateOfficeMenu(page, 'File', 'Export', 'Diagram structure…');
  const dialog = page.getByRole('dialog', { name: 'Export diagram structure' });
  await dialog.getByRole('combobox').selectOption(format);
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save as…' }).click();
  const file = await download;
  expect(file.suggestedFilename().endsWith('.' + format)).toBe(true);
  return readFileSync((await file.path())!, 'utf8');
}
test('preview, import, edit-ready storage and graph exports work locally on a large UML page', async ({
  page,
  context,
}) => {
  test.setTimeout(75000);
  await page.goto('/');
  const dialog = await openImport(page);
  await context.setOffline(true);
  await dialog
    .getByLabel('Local file')
    .setInputFiles('docs/examples/energy-campus.mmd');
  await expect(
    dialog.locator('svg.diagram-text-preview [data-node-id]'),
  ).toHaveCount(57);
  await expect(dialog.locator('[data-connection-id]')).toHaveCount(56);
  await dialog.getByRole('button', { name: 'New project' }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const download = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download project', exact: true })
    .click();
  const sheet = (
    await importProject(readFileSync((await (await download).path())!))
  ).documents[0].pages[0];
  expect(sheet.nodes.filter((n) => n.kind === 'table')).toHaveLength(57);
  expect(sheet.connections).toHaveLength(56);
  expect(await save(page, 'mmd')).toContain('Campus o-- Building');
  expect(await save(page, 'dot')).toContain('arrowtail=odiamond');
  expect(JSON.parse(await save(page, 'json')).edges).toHaveLength(56);
});
test('bad input cannot replace a project or reuse a previous preview and DOT has explicit confirmation', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openImport(page);
  const source = dialog.locator('textarea'),
    create = dialog.getByRole('button', { name: 'New project' });
  await source.fill('classDiagram\nA <|-- B');
  await expect(dialog.locator('[data-endpoint-marker=triangle]')).toHaveCount(
    1,
  );
  await source.fill('classDiagram\nclick A href "https://example.org"');
  await expect(create).toBeDisabled();
  await expect(dialog.getByRole('alert')).toContainText('line 2');
  await dialog.getByRole('combobox').selectOption('dot');
  await source.fill('digraph G { a -> b; b -> c; }');
  await expect(create).toBeEnabled();
  await create.click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await expect(
    page.locator('.interactive-canvas [data-connection-id]').first(),
  ).toBeVisible();
  expect(await save(page, 'md')).toBe('# a\n## b\n### c\n');
  await openImport(page);
  await dialog
    .getByLabel('Local file')
    .setInputFiles('docs/examples/release-plan.mmd');
  await expect(dialog.locator('.diagram-text-preview')).toBeVisible();
  await expect(dialog.locator('.diagram-text-preview')).toContainText(
    'Release review',
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await save(page, 'md')).toBe('# a\n## b\n### c\n');
});

test('Mermaid ER previews native tables with keys and exports connector multiplicities', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const dialog = await openImport(page);
  await dialog
    .getByLabel('Local file')
    .setInputFiles('docs/examples/library.mmd');
  await expect(
    dialog.locator('svg.diagram-text-preview [data-node-id]'),
  ).toHaveCount(4);
  await expect(dialog.locator('[data-connection-id]')).toHaveCount(3);
  await expect(dialog.locator('svg.diagram-text-preview')).toContainText(
    'FK reader_id',
  );
  await dialog.getByRole('button', { name: 'New project' }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const labels = page.locator('.interactive-canvas .scene-edge-label');
  await expect(labels).toHaveCount(3);
  const readable = await labels.evaluateAll((items) => {
    const boxes = Array.from(
      document.querySelectorAll('.interactive-canvas [data-node-id]'),
      (node) => node.getBoundingClientRect(),
    );
    for (const item of items) {
      const a = item.getBoundingClientRect();
      if (
        boxes.some(
          (b) =>
            a.right > b.left &&
            a.left < b.right &&
            a.bottom > b.top &&
            a.top < b.bottom,
        )
      )
        return false;
      const style = getComputedStyle(item);
      if (style.stroke === 'none' || style.fill === style.stroke) return false;
      boxes.push(a);
    }
    return true;
  });
  expect(readable).toBe(true);
  const text = await save(page, 'mmd');
  expect(text).toContain('erDiagram');
  expect(text).toContain('string email UK');
  expect(text).toContain('COPY ||..o{ LOAN : "included"');
  const restored = await openImport(page);
  await restored.getByRole('textbox').fill(text);
  await expect(restored.locator('[data-connection-id]')).toHaveCount(3);
  await restored
    .getByRole('textbox')
    .fill('erDiagram\nA ||--o{ B : "assigned_to"\nA ||--o{ B : "reviewed_by"');
  const roles = restored.locator('.scene-edge-label');
  await expect(roles).toHaveCount(2);
  await expect(roles.first()).toContainText('assigned_to');
  expect(
    await roles.evaluateAll(([a, b]) => {
      const first = a.getBoundingClientRect();
      const second = b.getBoundingClientRect();
      return first.right < second.left || second.right < first.left;
    }),
  ).toBe(true);
  await restored.getByRole('textbox').fill('erDiagram\nA ||--|{ A : cycle');
  await expect(restored.getByRole('alert')).toBeVisible();
  await expect(
    restored.getByRole('button', { name: 'New project' }),
  ).toBeDisabled();
});

test('sequence messages are native and a rejected self-call leaves the diagram intact', async ({
  page,
  context,
}) => {
  await page.goto('/');
  const dialog = await openImport(page);
  await context.setOffline(true);
  await dialog
    .getByLabel('Local file')
    .setInputFiles('docs/examples/lab-reservation.mmd');
  await expect(
    dialog.locator('svg.diagram-text-preview [data-node-id]'),
  ).toHaveCount(13);
  await expect(dialog.locator('[data-connection-id]')).toHaveCount(15);
  await dialog.getByRole('button', { name: 'New project' }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const text = await save(page, 'mmd');
  expect(text).toContain('P1-)P2: Reserve room 12');
  expect(text).toContain('P1-->>P0: Confirm reservation');
  await openImport(page);
  await dialog.locator('textarea').fill('sequenceDiagram\nA->>A: self');
  await expect(
    dialog.getByRole('button', { name: 'New project' }),
  ).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page
    .getByRole('dialog', { name: 'Unsaved editor draft' })
    .getByRole('button', { name: 'Discard draft' })
    .click();
  await expect(dialog).toBeHidden();
  // The canvas culls offscreen activations on narrow devices.
  expect(await save(page, 'mmd')).toBe(text);
});

for (const name of ['activity', 'components', 'use-cases']) {
  test(
    'DOT preserves native UML roles offline for ' + name,
    async ({ page, context }) => {
      await page.goto('/');
      const dialog = await openImport(page);
      await context.setOffline(true);
      await dialog
        .getByLabel('Local file')
        .setInputFiles('docs/examples/lab-' + name + '.dot');
      await dialog.getByRole('button', { name: 'New project' }).click();
      await expect(page.locator('.save-status')).toHaveText(
        'Saved on this device',
      );
      const text = await save(page, 'dot');
      expect(text).toContain(
        'uml=' +
          {
            activity: 'action',
            components: 'component',
            'use-cases': 'usecase',
          }[name],
      );
      expect(text).not.toContain('http');
    },
  );
}
