import { savedDraft } from './saved-draft';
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

async function reopenOffline(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.context().setOffline(true);
  await page.reload();
  await button(page, 'Open project').click();
  await editor(page).click();
}

const draftPanel = (page: Page) =>
  page.getByRole('group', { name: 'Unsaved editor draft' });

test('offline restart offers an incomplete draft separately from the last valid diagram', async ({
  page,
}, testInfo) => {
  await rectangle(page);
  await editor(page).click();
  const model = await read(page);
  model.shapes[0].text = 'Campus · LAN';
  const valid = JSON.stringify(model);
  const draft = valid.slice(0, -1);
  await code(page).fill(valid);
  await code(page).fill(draft);
  await savedDraft(page, draft);
  // Wait for the valid change to reach the library even though editing is incomplete.
  await expect
    .poll(
      async () => {
        const other = await page.context().newPage();
        try {
          await other.goto('/');
          await button(other, 'Open project').click();
          return await canvas(other)
            .locator('[data-node-id]')
            .first()
            .textContent({ timeout: 2000 })
            .catch(() => '');
        } finally {
          await other.close();
        }
      },
      { timeout: 15000 },
    )
    .toContain('Campus');
  await reopenOffline(page);
  const panel = draftPanel(page);
  await expect(panel.getByRole('textbox')).toHaveValue(draft);
  await expect(canvas(page).locator('[data-node-id]')).toContainText('Campus');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: testInfo.outputPath('draft-recovery.png') });
  await panel.getByRole('button', { name: 'Resume draft' }).press('Enter');
  await expect(code(page)).toHaveValue(draft);
  await expect(code(page)).toHaveAttribute('aria-invalid', 'true');
  model.shapes[0].text = 'Campus · WAN';
  await code(page).fill(JSON.stringify(model));
  await expect(canvas(page).locator('[data-node-id]')).toContainText('WAN');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await reopenOffline(page);
  await expect(code(page)).toHaveValue(/WAN/);
  await expect(panel).toHaveCount(0);
});

test('a later page revision keeps the interrupted text available for copying only', async ({
  page,
  context,
}) => {
  await rectangle(page);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor(page).click();
  const text = '{"shapes": [';
  await code(page).fill(text);
  await savedDraft(page, text);
  const other = await context.newPage();
  await other.setViewportSize(page.viewportSize()!);
  await other.goto('/');
  await button(other, 'Open project').click();
  await editor(other).click();
  const model = await read(other);
  model.shapes[0].text = 'New work';
  await code(other).fill(JSON.stringify(model));
  await expect(other.locator('.save-status')).toHaveText(
    'Saved on this device',
  );
  await other.close();
  await reopenOffline(page);
  const panel = draftPanel(page);
  await expect(panel.getByRole('textbox')).toHaveValue(text);
  await expect(panel.getByRole('button', { name: 'Resume draft' })).toHaveCount(
    0,
  );
  await expect(code(page)).toHaveValue(/New work/);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.documentElement.dataset.copied = value;
        },
      },
    });
  });
  await button(page, 'Copy draft text').press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-copied', text);
  await expect(panel.getByRole('status')).toHaveText('Draft text copied.');
  await expect(code(page)).toHaveValue(/New work/);
  await savedDraft(page, text);
  await panel.getByRole('button', { name: 'Discard draft' }).click();
  await expect(panel).toHaveCount(0);
  await reopenOffline(page);
  await expect(code(page)).toHaveValue(/New work/);
  await expect(panel).toHaveCount(0);
});

test('a blocked clipboard selects the exact draft without resuming or discarding it', async ({
  page,
}) => {
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor(page).click();
  const saved = await code(page).inputValue();
  const first = '{"title": "Köln 🛰️"';
  const second = '{"title": "Verteiler"';
  await code(page).fill(first);
  await savedDraft(page, first);
  await reopenOffline(page);
  await code(page).fill(second);
  await savedDraft(page, second);
  await reopenOffline(page);
  const panel = draftPanel(page);
  const preview = panel.getByRole('textbox');
  await expect(preview).toHaveValue(second);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () =>
          new Promise((_, reject) => {
            window.addEventListener('deny-copy', () => reject(new Error()), {
              once: true,
            });
          }),
      },
    });
  });
  const copy = button(page, 'Copy draft text');
  // A late permission denial must not take focus back from the editor.
  await copy.press('Enter');
  await code(page).focus();
  await page.evaluate(() => window.dispatchEvent(new Event('deny-copy')));
  await expect(copy).toBeEnabled();
  await expect(code(page)).toBeFocused();
  await copy.press('Enter');
  const older = button(page, 'Older draft');
  await older.press('Enter');
  await expect(preview).toHaveValue(first);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('deny-copy'));
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await expect(panel.getByRole('status')).toHaveCount(0);
  await expect(older).toBeFocused();
  await copy.press('Enter');
  await expect(preview).toBeFocused();
  await expect(panel.getByRole('status')).toContainText('Use the Copy command');
  expect(
    await preview.evaluate((field: HTMLTextAreaElement) =>
      field.value.slice(field.selectionStart, field.selectionEnd),
    ),
  ).toBe(first);
  await expect(code(page)).toHaveValue(saved);
  await savedDraft(page, first);
  await savedDraft(page, second);
});

test('the draft preview cannot discard text changed in another window', async ({
  page,
  context,
}) => {
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor(page).click();
  await page.locator('.source-toolbar select').selectOption('mmd');
  const field = page.getByRole('textbox', { name: 'Diagram source' });
  await field.fill('flowchart LR\nA[');
  await savedDraft(page, 'flowchart LR\nA[');
  const other = await context.newPage();
  await other.setViewportSize(page.viewportSize()!);
  await other.goto('/');
  await button(other, 'Open project').click();
  await editor(other).click();
  const panel = draftPanel(other);
  await expect(panel.getByRole('textbox')).toHaveValue('flowchart LR\nA[');
  const changed = 'flowchart LR\nA[Київ';
  await field.fill(changed);
  await savedDraft(page, changed);
  await panel.getByRole('button', { name: 'Discard draft' }).click();
  await expect(panel.getByRole('textbox')).toHaveValue(changed);
  await other.close();
  await reopenOffline(page);
  await draftPanel(page).getByRole('button', { name: 'Resume draft' }).click();
  await expect(field).toHaveValue(changed);
  await button(page, 'Discard draft').click();
  await expect(canvas(page).locator('[data-node-id]')).toHaveCount(0);
});

test('a held Discard cannot remove a new draft that replaces the preview during zoom', async ({
  page,
  context,
}) => {
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor(page).click();
  await code(page).fill('{"first":');
  await savedDraft(page, '{"first":');
  const other = await context.newPage();
  await other.setViewportSize(page.viewportSize()!);
  await other.goto('/');
  await button(other, 'Open project').click();
  await editor(other).click();
  const preview = draftPanel(other).getByRole('textbox');
  await expect(preview).toHaveValue('{"first":');
  await button(other, 'Discard draft').hover();
  await other.mouse.down();
  const replacement = '{"changed":';
  await code(page).fill(replacement);
  await savedDraft(page, replacement);
  await canvas(other).dispatchEvent('wheel', { deltaY: -100, ctrlKey: true });
  await expect(preview).toHaveValue(replacement);
  await other.mouse.up();
  await expect(other.locator('.save-status')).toHaveText(
    'Saved on this device',
  );
  await savedDraft(other, replacement);
  await reopenOffline(other);
  await expect(preview).toHaveValue(replacement);
  await other.close();
});

test('draft recovery retains local aliases for new shapes and connectors', async ({
  page,
}) => {
  await rectangle(page);
  await editor(page).click();
  const model = await read(page);
  const a = model.shapes[0];
  model.shapes.push({ ...a, id: 'lab', x: a.x + 220, text: 'Lab' });
  model.connections.push({
    id: 'cable',
    layer: a.layer,
    from: { shape: a.id },
    to: { shape: 'lab' },
    label: 'LAN',
  });
  await code(page).fill(JSON.stringify(model));
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const draft = JSON.stringify(model).slice(0, -1);
  await code(page).fill(draft);
  await savedDraft(page, draft);
  await reopenOffline(page);
  await button(page, 'Resume draft').click();
  model.shapes[1].text = 'Server lab';
  await code(page).fill(JSON.stringify(model));
  await expect(canvas(page).locator('[data-node-id]').last()).toContainText(
    'Server lab',
  );
  await expect(canvas(page).locator('[data-connection-id]')).toHaveCount(1);
});

test('a failed project save keeps the corrected text for recovery', async ({
  page,
}) => {
  await rectangle(page);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor(page).click();
  const model = await read(page);
  await code(page).fill('{');
  await savedDraft(page, '{');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (this.name === 'projects' && typeof key === 'string')
        throw new DOMException('Full', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
  model.shapes[0].text = 'Recovery';
  const corrected = JSON.stringify(model);
  await code(page).fill(corrected);
  await code(page).fill(corrected + ' ');
  await expect(
    page.getByText(/Local storage or file access failed/).first(),
  ).toBeVisible();
  await savedDraft(page, corrected);
  await reopenOffline(page);
  await expect(draftPanel(page).getByRole('textbox')).toHaveValue(corrected);
  await expect(canvas(page).locator('[data-node-id]')).not.toContainText(
    'Recovery',
  );
});

test('two sessions editing the same recovered draft keep independent text', async ({
  page,
  context,
}) => {
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor(page).click();
  await code(page).fill('{');
  await savedDraft(page, '{');
  const other = await context.newPage();
  await other.setViewportSize(page.viewportSize()!);
  await other.goto('/');
  await button(other, 'Open project').click();
  await editor(other).click();
  await button(other, 'Resume draft').click();
  await code(page).fill('{"first"');
  await savedDraft(page, '{"first"');
  await code(other).fill('{"second"');
  await savedDraft(other, '{"second"');
  await savedDraft(other, '{"first"');
  await code(page).fill('{"latest"');
  await savedDraft(page, '{"latest"');
  await other.close();
  await reopenOffline(page);
  const panel = draftPanel(page);
  const preview = panel.getByRole('textbox');
  const older = button(page, 'Older draft');
  const newer = button(page, 'Newer draft');
  await expect(preview).toHaveValue('{"latest"');
  await expect(panel).toContainText('Draft 1 of 2');
  await expect(newer).toBeDisabled();
  await older.press('Enter');
  await expect(preview).toHaveValue('{"second"');
  await expect(panel).toContainText('Draft 2 of 2');
  await expect(older).toBeDisabled();
  await expect(older).toBeFocused();
  await newer.press('Space');
  await expect(preview).toHaveValue('{"latest"');
  await savedDraft(page, '{"second"');
  await savedDraft(page, '{"latest"');
  await button(page, 'Discard draft').click();
  await expect(preview).toHaveValue('{"second"');
  await expect(older).toHaveCount(0);
  await expect(newer).toHaveCount(0);
});

test('resume an older Mermaid draft offline without losing the newer JSON copy', async ({
  page,
  context,
}) => {
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor(page).click();
  const other = await context.newPage();
  await other.setViewportSize(page.viewportSize()!);
  await other.goto('/');
  await button(other, 'Open project').click();
  await editor(other).click();
  await page.locator('.source-toolbar select').selectOption('mmd');
  const diagram = 'flowchart LR\nA[Campus · Köln';
  const json = '{"title": "Newer copy"';
  const source = page.getByRole('textbox', { name: 'Diagram source' });
  await source.fill(diagram);
  await savedDraft(page, diagram);
  await code(other).fill(json);
  await savedDraft(other, json);
  await other.close();
  await reopenOffline(page);
  const panel = draftPanel(page);
  const preview = panel.getByRole('textbox');
  await expect(preview).toHaveValue(json);
  await button(page, 'Older draft').click();
  await expect(preview).toHaveValue(diagram);
  await expect(panel).toContainText('Mermaid');
  await button(page, 'Resume draft').click();
  await expect(source).toHaveValue(diagram);
  await expect(panel).toHaveCount(0);
  await button(page, 'Discard draft').click();
  await expect(preview).toHaveValue(json);
  await expect(button(page, 'Older draft')).toHaveCount(0);
  await reopenOffline(page);
  await expect(preview).toHaveValue(json);
  await expect(canvas(page).locator('[data-node-id]')).toHaveCount(0);
});

test('browsing drafts rechecks the page revision and cannot delete a different window’s edit', async ({
  page,
  context,
}) => {
  await rectangle(page);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor(page).click();
  const other = await context.newPage();
  await other.setViewportSize(page.viewportSize()!);
  await other.goto('/');
  await button(other, 'Open project').click();
  await editor(other).click();
  const stale = '{"old":';
  await code(other).fill(stale);
  await savedDraft(other, stale);
  const model = await read(page);
  model.shapes[0].text = 'Current drawing';
  await code(page).fill(JSON.stringify(model));
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const current = '{"current":';
  await code(page).fill(current);
  await savedDraft(page, current);
  await reopenOffline(page);
  const panel = draftPanel(page);
  const preview = panel.getByRole('textbox');
  await expect(preview).toHaveValue(current);
  await expect(button(page, 'Resume draft')).toBeEnabled();
  await button(page, 'Older draft').press('Enter');
  await expect(preview).toHaveValue(stale);
  await expect(button(page, 'Resume draft')).toHaveCount(0);
  await expect(preview).toHaveJSProperty('readOnly', true);
  const updated = '{"old": "Edited elsewhere"';
  await code(other).fill(updated);
  await savedDraft(other, updated);
  await button(page, 'Discard draft').click();
  await expect(preview).toHaveValue(updated);
  await expect(page.getByRole('alert')).toContainText('Nothing was discarded');
  await expect(button(page, 'Resume draft')).toHaveCount(0);
  await button(page, 'Older draft').click();
  await expect(preview).toHaveValue(current);
  await expect(button(page, 'Resume draft')).toBeEnabled();
  await expect(code(page)).toHaveValue(/Current drawing/);
  await savedDraft(page, updated);
  await other.close();
});

for (const missing of ['removed', 'damaged']) {
  test(`keep the selected draft when the older copy is ${missing}`, async ({
    page,
    context,
  }) => {
    await expect(page.locator('.save-status')).toHaveText(
      'Saved on this device',
    );
    await editor(page).click();
    const newest = '{"recent":';
    const selected = '{"middle":';
    await code(page).fill(newest);
    await savedDraft(page, newest);
    const other = await context.newPage();
    await other.goto('/');
    // Work on a private browser database. Simulate an interrupted older
    // copy and a concurrent removal without touching the project record.
    const update = (operation: string) =>
      other.evaluate(
        ({ operation, selected }) =>
          new Promise<void>((resolve, reject) => {
            const open = indexedDB.open('koxora-projects', 1);
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const tx = db.transaction('projects', 'readwrite');
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
              tx.onabort = () => reject(tx.error);
              const store = tx.objectStore('projects');
              const request = store.openCursor(
                IDBKeyRange.bound(['draft-v1'], ['draft-v1', []]),
                'prev',
              );
              request.onsuccess = () => {
                const row = request.result!;
                const prefix = (row.key as string[]).slice(0, 3);
                const oldest = [...prefix, '2000-01-01T00:00:00.000Z/1'];
                if (operation === 'removed') return void store.delete(oldest);
                if (operation === 'damaged') return void store.put('{', oldest);
                const draft = JSON.parse(row.value);
                store.add(JSON.stringify({ ...draft, text: selected }), [
                  ...prefix,
                  '2000-01-01T00:00:00.000Z/2',
                ]);
                store.add(
                  JSON.stringify({ ...draft, text: '{"oldest":' }),
                  oldest,
                );
              };
            };
          }),
        { operation, selected },
      );
    await update('seed');
    await reopenOffline(page);
    const panel = draftPanel(page);
    const preview = panel.getByRole('textbox');
    const older = button(page, 'Older draft');
    await expect(panel).toContainText('Draft 1 of 3');
    await older.click();
    await expect(preview).toHaveValue(selected);
    await update(missing);
    await older.click();
    await expect(panel).toContainText('Draft 2 of 2');
    await expect(older).toBeDisabled();
    await expect(preview).toHaveValue(selected);
    if (missing === 'damaged')
      await expect(panel).toContainText('Skipped unreadable drafts');
    else await expect(panel.getByRole('status')).toHaveCount(0);
    const newer = button(page, 'Newer draft');
    await newer.focus();
    const camera = await canvas(page).getAttribute('data-camera');
    await canvas(page).dispatchEvent('wheel', { deltaY: -100, ctrlKey: true });
    await expect(canvas(page)).not.toHaveAttribute('data-camera', camera!);
    await expect(page.locator('.save-status')).toHaveText(
      'Saved on this device',
    );
    await expect(newer).toBeFocused();
    await expect(button(page, 'Resume draft')).toBeEnabled();
    await expect(preview).toHaveValue(selected);
    await expect(older).toBeDisabled();
    await newer.press('Enter');
    await expect(preview).toHaveValue(newest);
    await older.click();
    await expect(preview).toHaveValue(selected);
    await other.close();
  });
}
