import { expect, test, type Page } from '@playwright/test';

const canvas = (page: Page) => page.locator('.interactive-canvas');
const code = (page: Page) =>
  page.getByRole('textbox', { name: 'Page code', exact: true });
const editor = (page: Page) =>
  page.getByRole('tab', { name: 'Editor', exact: true });
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function read(page: Page) {
  return JSON.parse(await code(page).inputValue()) as {
    shapes: {
      id: string;
      layer: string;
      x: number;
      text: string;
      points?: unknown[];
    }[];
    connections: {
      id: string;
      layer: string;
      from: { shape: string };
      to: { shape: string };
      label: string;
    }[];
  };
}

async function rectangle(page: Page) {
  await page
    .locator('.shape-palette')
    .getByRole('button', { name: 'Rectangle', exact: true })
    .click();
  await canvas(page).click();
  await expect(canvas(page).locator('[data-node-id]')).toHaveCount(1);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await button(page, 'New project').click();
  await expect(canvas(page)).toHaveAttribute('data-camera', /zoom/);
});

test('a drawn shape, its code and a connector share the canvas, history and saved project', async ({
  page,
}) => {
  await rectangle(page);
  const nodes = canvas(page).locator('[data-node-id]');
  const original = await nodes.getAttribute('data-node-id');
  await editor(page).click();
  await expect(code(page)).toBeVisible();
  await expect(page.locator('.canvas-stage')).not.toHaveAttribute('inert', '');
  const model = await read(page);
  expect(model.shapes).toMatchObject([{ kind: 'rectangle' }]);
  const first = model.shapes[0];
  first.text = 'Plan';
  model.shapes.push({
    ...first,
    id: 'release',
    x: first.x + 240,
    text: 'Release',
  });
  model.connections.push({
    id: 'next',
    layer: first.layer,
    from: { shape: first.id },
    to: { shape: 'release' },
    label: 'Build',
  });
  await code(page).fill(JSON.stringify(model));
  await expect(nodes).toHaveCount(2);
  await expect(canvas(page).locator('.scene-edge-label')).toHaveText('Build');
  await expect(nodes.first()).toHaveAttribute('data-node-id', original!);
  await expect(code(page)).toHaveAttribute('aria-invalid', 'false');
  await expect(button(page, 'Undo')).toBeEnabled();
  await button(page, 'Undo').click();
  await expect(nodes).toHaveCount(1);
  await expect(code(page)).not.toHaveValue(/Release/);
  await expect(canvas(page).locator('[data-connection-id]')).toHaveCount(0);
  await button(page, 'Redo').click();
  await expect(code(page)).toHaveValue(/Release/);
  await expect(nodes.first()).toContainText('Plan');

  const bounds = (await nodes.first().boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 96, y, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => (await read(page)).shapes[0].x)
    .toBeLessThan(first.x);
  const moved = (await read(page)).shapes[0].x;
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await button(page, 'Open project').click();
  await editor(page).click();
  await expect(canvas(page).locator('.scene-edge-label')).toHaveText('Build');
  expect((await read(page)).shapes[0]).toMatchObject({
    text: 'Plan',
    x: moved,
  });
});

test('composition end and final input share one page edit even before a render', async ({
  page,
}) => {
  await rectangle(page);
  await editor(page).click();
  const field = code(page);
  const original = await field.inputValue();
  await field.focus();
  await field.evaluate((input: HTMLTextAreaElement) => {
    // Emulate the browser's own text insertion without React's value setter.
    const set = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!;
    const initial = input.value;
    input.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true }),
    );
    set.call(input, initial.replace('"text": ""', '"text": "東京"'));
    input.dispatchEvent(
      new CompositionEvent('compositionend', { bubbles: true, data: '東京' }),
    );
    set.call(input, initial.replace('"text": ""', '"text": "東京駅"'));
    input.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: '東京駅',
      }),
    );
  });
  const node = canvas(page).locator('[data-node-id]');
  await expect(node).toContainText('東京駅');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await button(page, 'Undo').click();
  await expect(field).toHaveValue(original);
  await button(page, 'Redo').click();
  await expect(node).toContainText('東京駅');
});

test('incomplete code and omitted objects preserve the drawing and draft', async ({
  page,
}) => {
  await rectangle(page);
  await editor(page).click();
  const source = code(page);
  const model = await read(page);
  const alert = page.locator('.source-editor').getByRole('alert');
  for (const draft of [
    '{"shapes": [',
    JSON.stringify({ ...model, shapes: [] }),
  ]) {
    await source.fill(draft);
    await expect(alert).toBeVisible();
    await expect(source).toHaveValue(draft);
    await expect(canvas(page).locator('[data-node-id]')).toHaveCount(1);
    await button(page, 'Reload page code').click();
    await expect(alert).toHaveCount(0);
    expect(await read(page)).toEqual(model);
  }
});

test('freehand input updates the open editor and follows page navigation', async ({
  page,
}) => {
  await editor(page).click();
  expect((await read(page)).shapes).toEqual([]);
  await page.getByRole('tab', { name: 'Draw', exact: true }).click();
  await page.locator('[data-ink="pen"]').click();
  const bounds = (await canvas(page).boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x - 70, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 40, { steps: 5 });
  await page.mouse.move(x + 70, y, { steps: 5 });
  await page.mouse.up();
  await expect(code(page)).toHaveValue(/"freehand"/);
  const stroke = (await read(page)).shapes[0];
  expect(stroke.points!.length).toBeGreaterThan(2);
  await page.locator('.sheet-add').click();
  const tabs = page.locator('.workbook-sheet-tabs [role=tab]');
  await expect(tabs).toHaveCount(2);
  await expect(editor(page)).toHaveAttribute('aria-selected', 'true');
  expect((await read(page)).shapes).toEqual([]);
  await tabs.first().click();
  await expect(code(page)).toHaveValue(/"freehand"/);
  expect((await read(page)).shapes[0].points).toEqual(stroke.points);
});

test('typing through invalid JSON retains the draft and keeps valid edits in one undo step', async ({
  page,
}) => {
  await rectangle(page);
  await editor(page).click();
  const field = code(page);
  const original = await field.inputValue();
  const start = original.indexOf('"text": ""') + 9;
  expect(start).toBeGreaterThan(8);
  await field.fill(original.slice(0, start));
  await page.getByRole('tab', { name: 'Properties', exact: true }).click();
  await editor(page).click();
  await expect(field).toHaveValue(original.slice(0, start));
  await field.fill(original);
  await field.evaluate(
    (input: HTMLTextAreaElement, index: number) =>
      input.setSelectionRange(index, index),
    start,
  );
  await field.pressSequentially('Studio');
  await expect(canvas(page).locator('[data-node-id]')).toContainText('Studio');
  await button(page, 'Undo').click();
  await expect(field).toHaveValue(original);
  await expect(canvas(page).locator('[data-node-id]')).toHaveCount(1);
});

test('source undo and redo keep the caret in the field and the last valid drawing intact', async ({
  page,
}) => {
  await rectangle(page);
  await editor(page).click();
  const input = code(page);
  const original = await input.inputValue();
  await input.focus();
  await input.press('Control+Home');
  await page.keyboard.insertText('invalid');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await input.press('Control+z');
  await expect(input).toHaveValue(original);
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await input.press('Control+Shift+z');
  await expect(input).toHaveValue('invalid' + original);
  await expect(input).toBeFocused();
  await expect(canvas(page).locator('[data-node-id]')).toHaveCount(1);
  await input.press('Control+z');
  for (const scale of [1, 1.25, 2]) {
    const metrics = await input.evaluate((element, scale) => {
      const field = element as HTMLTextAreaElement;
      const root = field.closest<HTMLElement>('.source-code')!;
      root.style.setProperty('--ui-scale', String(scale));
      return [
        field,
        root.querySelector('.source-gutter > div > div')!,
        root.querySelector('.source-mirror > div')!,
      ].map((item) => {
        const { fontFamily, lineHeight, fontSize } = getComputedStyle(item);
        return { fontFamily, lineHeight, fontSize };
      });
    }, scale);
    expect(metrics[0].fontFamily).toContain('JetBrains Mono');
    expect(metrics[1]).toEqual(metrics[0]);
    expect(metrics[2]).toEqual(metrics[0]);
    expect(parseFloat(metrics[0].lineHeight)).toBeGreaterThan(
      parseFloat(metrics[0].fontSize),
    );
  }
});

test('page JSON export and confirmed import create an independent, undoable page offline', async ({
  page,
}) => {
  await rectangle(page);
  await editor(page).click();
  const field = code(page);
  const model = await read(page);
  model.shapes[0].text = 'Grüße 東京';
  await field.fill(JSON.stringify(model));
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await page.context().setOffline(true);
  const download = page.waitForEvent('download');
  await button(page, 'Export JSON').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.json$/);
  const input = page.locator('.page-code input[type=file]');
  const tabs = page.locator('.workbook-sheet-tabs [role=tab]');
  const original = await read(page);
  await input.setInputFiles(await file.path());
  const confirm = page.getByRole('group', { name: 'Open JSON' });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(tabs).toHaveCount(1);
  await input.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await confirm.getByRole('button', { name: 'Add page' }).click();
  await expect(page.locator('.source-editor [role=alert]')).toBeVisible();
  expect(await read(page)).toEqual(original);
  await input.setInputFiles(await file.path());
  await confirm.getByRole('button', { name: 'Add page' }).click();
  await expect(tabs).toHaveCount(2);
  const copy = await read(page);
  expect(copy.shapes[0].id).not.toEqual(original.shapes[0].id);
  expect(copy.shapes[0].text).toBe('Grüße 東京');
  await button(page, 'Undo').click();
  await expect(tabs).toHaveCount(1);
  expect(await read(page)).toEqual(original);
  await button(page, 'Redo').click();
  await expect(tabs).toHaveCount(2);
  expect(await read(page)).toEqual(copy);
});
