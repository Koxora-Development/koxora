import { expect, test, type Page } from './download-test';
import { readFileSync } from 'node:fs';
import {
  createProject,
  exportProject,
  importProject,
} from '../../packages/project/src/index';
const canvas = (page: Page) =>
  page.getByRole('region', { name: 'Interactive canvas', exact: true });
async function camera(page: Page) {
  await expect(canvas(page)).toHaveAttribute('data-camera', /zoom/);
  return JSON.parse((await canvas(page).getAttribute('data-camera'))!) as {
    x: number;
    y: number;
    zoom: number;
  };
}
async function create(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await camera(page);
}
async function saved(page: Page) {
  await expect(
    page.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
}
async function imported(page: Page) {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles('packages/project/fixtures/complete-v1.koxora');
  await saved(page);
}

test('pointer-centered zoom, wheel pan, drag, keyboard, resize and expanded canvas', async ({
  page,
}) => {
  await create(page);
  // On narrow screens the toolbars precede the canvas in the scrollable workspace.
  await canvas(page).scrollIntoViewIfNeeded();
  const box = (await canvas(page).boundingBox())!;
  const anchor = {
    x: Math.round(box.x + box.width * 0.3) - box.x,
    y: Math.round(box.y + box.height * 0.4) - box.y,
  };
  await canvas(page).dispatchEvent('wheel', {
    clientX: box.x + anchor.x,
    clientY: box.y + anchor.y,
    deltaY: -300,
    ctrlKey: true,
  });
  await expect.poll(async () => (await camera(page)).zoom).toBeGreaterThan(1);
  const zoomed = await camera(page);
  const world = { x: anchor.x - box.width / 2, y: anchor.y - box.height / 2 };
  expect((world.x - zoomed.x) * zoomed.zoom + box.width / 2).toBeCloseTo(
    anchor.x,
    3,
  );
  expect((world.y - zoomed.y) * zoomed.zoom + box.height / 2).toBeCloseTo(
    anchor.y,
    3,
  );
  await canvas(page).dispatchEvent('wheel', { deltaX: 30, deltaY: 60 });
  await expect
    .poll(async () => (await camera(page)).x)
    .toBeCloseTo(zoomed.x + 30 / zoomed.zoom, 3);
  await page.getByRole('button', { name: 'Navigate', exact: true }).click();
  await canvas(page).scrollIntoViewIfNeeded();
  const beforeDrag = await camera(page);
  const dragBox = (await canvas(page).boundingBox())!;
  await page.mouse.move(dragBox.x + 100, dragBox.y + 80);
  await page.mouse.down();
  await page.mouse.move(dragBox.x + 160, dragBox.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await camera(page)).x)
    .toBeCloseTo(beforeDrag.x - 60 / zoomed.zoom, 3);
  const beforeKey = await camera(page);
  await canvas(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await camera(page)).x)
    .toBeCloseTo(beforeKey.x + 40 / zoomed.zoom, 3);
  const stable = await camera(page);
  for (const width of [1440, 800, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await camera(page)).toEqual(stable);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page
    .getByRole('button', { name: 'Expand canvas', exact: true })
    .click();
  await expect(page.locator('.canvas-expanded')).toBeVisible();
  expect(await camera(page)).toEqual(stable);
  await page.getByLabel('Spacing', { exact: true }).focus();
  await page.keyboard.press('Tab');
  expect(
    await page
      .locator('.canvas-workbook-expanded')
      .evaluate((root) => root.contains(document.activeElement)),
  ).toBe(true);
  // The persistent dock participates in the expanded workspace's focus order.
  for (let index = 0; index < 30; index++) {
    await page.keyboard.press('Tab');
    expect(
      await page
        .locator('.canvas-workbook-expanded')
        .evaluate((root) => root.contains(document.activeElement)),
    ).toBe(true);
  }
  const hideInspector = page.getByRole('button', {
    name: 'Hide inspector',
    exact: true,
  });
  if (await hideInspector.isVisible()) await hideInspector.click();
  await page
    .locator('.expanded-workbench-tools')
    .getByRole('button', { name: 'Restore workspace', exact: true })
    .click();
  await canvas(page).focus();
  await page.keyboard.press('0');
  await expect.poll(async () => (await camera(page)).zoom).toBe(1);
  await page.keyboard.press('Home');
  await expect.poll(() => camera(page)).toEqual({ x: 0, y: 0, zoom: 1 });
  await page.keyboard.press('Tab');
  await expect(canvas(page)).not.toBeFocused();
});

test('zoom and grid controls stay reachable in narrow and short windows', async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await create(page);
  const navigation = page.locator('.canvas-navigation');
  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    await expect(navigation).toBeVisible();
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(size.width);
    const targets = await navigation
      .locator('button, input')
      .evaluateAll((els) =>
        els.map((el) => {
          const { width, height, left, right } = el.getBoundingClientRect();
          return { width, height, left, right };
        }),
      );
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      expect(target.left).toBeGreaterThanOrEqual(0);
      expect(target.right).toBeLessThanOrEqual(size.width);
      if (hasTouch) {
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }
    }
    const zoom = navigation.getByRole('button', {
      name: 'Zoom in',
      exact: true,
    });
    const reset = navigation.getByRole('button', {
      name: 'Reset zoom',
      exact: true,
    });
    if (hasTouch) await zoom.tap();
    else await zoom.click();
    await expect.poll(async () => (await camera(page)).zoom).toBeGreaterThan(1);
    if (hasTouch) await reset.tap();
    else await reset.click();
    await expect.poll(async () => (await camera(page)).zoom).toBe(1);
    const group = navigation.locator('.canvas-grid-controls');
    const spacing = group.getByRole('spinbutton', {
      name: 'Spacing',
      exact: true,
    });
    await spacing.scrollIntoViewIfNeeded();
    await expect(spacing).toBeInViewport({ ratio: 0.95 });
    await expect(group.getByRole('button')).toHaveText(['Grid', 'Snap']);
    const controls = group.locator('button, .canvas-spacing > span, input');
    await expect(controls).toHaveCount(4);
    const row = await controls.evaluateAll((elements) =>
      elements.map((el) => {
        const { top, height, left, right } = el.getBoundingClientRect();
        return { top, height, left, right };
      }),
    );
    for (let i = 1; i < row.length; i++) {
      expect(Math.abs(row[i].top - row[0].top)).toBeLessThanOrEqual(1);
      expect(Math.abs(row[i].height - row[0].height)).toBeLessThanOrEqual(1);
      expect(row[i].left).toBeGreaterThanOrEqual(row[i - 1].right - 1);
    }
    if (size.width === 320) {
      const before = Number(await spacing.inputValue());
      await spacing.press('ArrowUp');
      await expect(spacing).toHaveValue(String(before + 1));
    }
  }
});

test('zoom and grid stay clear of the page strip at double interface scale', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  await create(page);
  const navigation = page.locator('.canvas-navigation');
  const spacing = navigation.getByRole('spinbutton', { name: 'Spacing' });
  await expect(spacing).toBeInViewport({ ratio: 0.95 });
  await expect(
    navigation.getByRole('button', { name: 'Fit content' }),
  ).toBeInViewport({
    ratio: 0.95,
  });
  await expect(page.locator('.canvas-welcome h2')).toBeVisible();
  await expect(page.locator('.canvas-hint')).toBeHidden();
  const bar = page.locator('.office-quickbar');
  expect(
    await bar.evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeLessThanOrEqual(1);
  const sheets = page.locator('.workbook-sheetbar');
  const top = await sheets.evaluate((el) => el.getBoundingClientRect().top);
  const bottom = await navigation.evaluate(
    (el) => el.getBoundingClientRect().bottom,
  );
  expect(bottom).toBeLessThanOrEqual(top + 1);
  await spacing.fill('1024');
  await spacing.press('ArrowDown');
  await expect(spacing).toHaveValue('1023');
});

test('grid, snap and viewport survive save, offline restart and portable export', async ({
  page,
  context,
}) => {
  await create(page);
  await canvas(page).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('+');
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await page.getByRole('button', { name: 'Snap', exact: true }).click();
  await page
    .getByRole('spinbutton', { name: 'Spacing', exact: true })
    .fill('32');
  await saved(page);
  const expected = await camera(page);
  const downloaded = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download project', exact: true })
    .click();
  const path = await (await downloaded).path();
  const project = await importProject(new Uint8Array(readFileSync(path!)));
  expect(project.documents[0].pages[0].viewport).toMatchObject(expected);
  expect(
    project.documents[0].pages[0].presentation['org.koxora.canvas'],
  ).toMatchObject({ version: 1, visible: false, snap: true, spacing: 32 });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => resolve(),
          { once: true },
        ),
      );
  });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  expect(await camera(page)).toEqual(expected);
  await expect(
    page.getByRole('button', { name: 'Grid', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(
    page.getByRole('button', { name: 'Snap', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('spinbutton', { name: 'Spacing', exact: true }),
  ).toHaveValue('32');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page.getByLabel('Import as a new project').check();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles(path!);
  await saved(page);
  expect(await camera(page)).toEqual(expected);
});

test('page changes flush a pending wheel gesture and restore independent viewports and active page', async ({
  page,
}) => {
  await imported(page);
  const pages = page.locator('[role=treeitem][data-page-id]');
  expect(await pages.count()).toBeGreaterThan(1);
  const first = await camera(page);
  // Dispatch and click in one task, before the 180ms gesture debounce can fire.
  await canvas(page).evaluate((element) => {
    element.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }),
    );
    (
      document
        .querySelectorAll('[role=treeitem][data-page-id]')
        .item(
          document.querySelectorAll('[role=treeitem][data-page-id]').length - 1,
        ) as HTMLButtonElement
    ).click();
  });
  await expect(pages.last()).toHaveAttribute('aria-selected', 'true');
  await canvas(page).focus();
  const beforeKey = await camera(page);
  await page.keyboard.press('ArrowLeft');
  await expect
    .poll(async () => (await camera(page)).x)
    .toBeCloseTo(beforeKey.x - 40 / beforeKey.zoom, 3);
  const last = await camera(page);
  await saved(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(pages.last()).toHaveAttribute('aria-selected', 'true');
  expect(await camera(page)).toEqual(last);
  if (!(await page.locator('.project-sidebar').isVisible()))
    await page
      .getByRole('button', { name: 'Project navigator', exact: true })
      .click();
  await pages.first().click();
  await expect
    .poll(async () => (await camera(page)).y)
    .toBeCloseTo(first.y + 100 / first.zoom, 3);
});

test('export captures an in-progress wheel gesture without waiting for autosave', async ({
  page,
}) => {
  await create(page);
  await saved(page);
  const downloaded = page.waitForEvent('download');
  await canvas(page).evaluate((element) => {
    element.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 75, cancelable: true }),
    );
    const button = document.querySelector<HTMLButtonElement>(
      '.office-quickbar button[aria-label="Download project"]',
    );
    if (!button) throw new Error('The Office export action is missing');
    button.click();
  });
  const path = await (await downloaded).path();
  const project = await importProject(new Uint8Array(readFileSync(path!)));
  expect(project.documents[0].pages[0].viewport.y).toBe(75);
});

test('German controls, focus help and grid styling work in both themes', async ({
  page,
}) => {
  await create(page);
  const originalViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 480 });
  const help = page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Help', exact: true });
  await help.click();
  await page
    .getByRole('menuitem', { name: 'Keyboard shortcuts', exact: true })
    .click();
  const reference = page.getByRole('dialog', {
    name: 'Keyboard shortcuts',
    exact: true,
  });
  await expect(reference).toContainText('Move, resize and arrange');
  const closeReference = reference.getByRole('button', {
    name: 'Close reference',
    exact: true,
  });
  await expect(closeReference).toBeInViewport({ ratio: 1 });
  const closeY = (await closeReference.boundingBox())!.y;
  expect(
    await reference.locator('.shortcut-guide').evaluate((guide) => {
      guide.scrollTop = guide.scrollHeight;
      return guide.scrollTop;
    }),
  ).toBeGreaterThan(0);
  expect((await closeReference.boundingBox())!.y).toBeCloseTo(closeY, 1);
  await closeReference.click();
  await expect(help).toBeFocused();
  await page.setViewportSize(originalViewport);
  await page
    .getByRole('button', { name: /^(Settings…|Einstellungen …)$/ })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Language', exact: true })
    .selectOption('de');
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('region', {
      name: 'Interaktive Zeichenfläche',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Einrasten', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: /^(Settings…|Einstellungen …)$/ })
    .click();
  await page
    .getByRole('button', { name: 'Erscheinungsbild', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Darstellung', exact: true })
    .selectOption('dark');
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Vergrößern', exact: true }).click();
  await expect(page.getByLabel('Zoomstufe', { exact: true })).toHaveText(
    '125 %',
  );
});

test('CSS coordinates stay correct at high DPR and touch/pen gestures end cleanly', async ({
  browser,
}) => {
  const context = await browser.newContext({
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 900 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await camera(page);
  await canvas(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await camera(page)).x).toBe(40);
  const box = (await canvas(page).boundingBox())!;
  // Synthetic pointer stream exercises multi-pointer routing; physical platform gestures remain a manual check.
  await canvas(page).evaluate((el) => {
    el.setPointerCapture = () => {};
    el.hasPointerCapture = () => false;
  });
  for (const [pointerId, x] of [
    [1, 100],
    [2, 200],
  ])
    await canvas(page).dispatchEvent('pointerdown', {
      pointerId,
      pointerType: 'touch',
      button: 0,
      clientX: box.x + x,
      clientY: box.y + 100,
    });
  await canvas(page).dispatchEvent('pointermove', {
    pointerId: 2,
    pointerType: 'touch',
    clientX: box.x + 300,
    clientY: box.y + 100,
  });
  await expect.poll(async () => (await camera(page)).zoom).toBe(2);
  for (const pointerId of [1, 2])
    await canvas(page).dispatchEvent('pointercancel', {
      pointerId,
      pointerType: 'touch',
    });
  await expect(canvas(page)).not.toHaveClass(/panning/);
  await saved(page);
  await canvas(page).dispatchEvent('pointerdown', {
    pointerId: 3,
    pointerType: 'pen',
    button: 0,
    clientX: box.x + 100,
    clientY: box.y + 100,
  });
  await canvas(page).dispatchEvent('pointermove', {
    pointerId: 3,
    pointerType: 'pen',
    clientX: box.x + 120,
    clientY: box.y + 100,
  });
  await canvas(page).dispatchEvent('pointerup', {
    pointerId: 3,
    pointerType: 'pen',
  });
  await saved(page);
  await context.close();
});

test('recovering a previous save remounts the canvas even with identical project and page IDs', async ({
  page,
}) => {
  await create(page);
  await saved(page);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await saved(page);
  const properties = page.getByRole('complementary', {
    name: 'Properties',
    exact: true,
  });
  if (!(await properties.isVisible()))
    await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  await properties.getByText('Project details', { exact: true }).click();
  await properties
    .getByRole('button', { name: 'Recover previous save', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Continue', exact: true })
    .click();
  await saved(page);
  await expect.poll(() => camera(page)).toEqual({ x: 0, y: 0, zoom: 1 });
  await expect(
    page.getByRole('button', { name: 'Grid', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  expect(await camera(page)).toEqual({ x: 0, y: 0, zoom: 1 });
});

test('expanded help closes independently and keeps background fields inaccessible', async ({
  page,
}) => {
  await create(page);
  await page
    .getByRole('button', { name: 'Expand canvas', exact: true })
    .click();
  await page
    .locator('.expanded-workbench-tools')
    .getByRole('button', { name: 'Keyboard shortcuts', exact: true })
    .click();
  await expect(
    page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .locator('.expanded-workbench-tools')
      .getByRole('button', { name: 'Keyboard shortcuts', exact: true }),
  ).toBeFocused();
  await expect(page.locator('.canvas-expanded')).toBeVisible();
  await expect(page.locator('.office-quickbar')).toHaveJSProperty(
    'inert',
    true,
  );
  const backgroundName = page.locator('.office-document-name input');
  await backgroundName.evaluate((element) => element.focus());
  await expect(backgroundName).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: 'Expand canvas', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole('textbox', { name: 'Project name', exact: true }),
  ).toBeVisible();
});

test('culling preserves paint order and imported labels remain inert text', async ({
  page,
}) => {
  const project = createProject(
    'Paint order',
    () => crypto.randomUUID(),
    '2026-01-01T00:00:00.000Z',
  );
  const model = project.documents[0].pages[0];
  model.nodes = [-600, 0].map((x, index) => ({
    id: crypto.randomUUID(),
    kind: 'rectangle',
    layerId: model.layers[0].id,
    geometry: { x, y: -50, width: 800, height: 100, rotation: 0 },
    content: { text: index ? '<img src=x onerror=alert(1)>' : 'First' },
    metadata: {},
    assetIds: [],
    dataBindings: [],
    extensions: {},
  }));
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles({
      name: 'order.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await camera(page);
  await expect(page.locator('.scene-label')).toHaveText([
    'First',
    '<img src=x onerror=alert(1)>',
  ]);
  await canvas(page).dispatchEvent('wheel', { deltaX: 700 });
  await expect(page.locator('.scene-label')).toHaveText([
    '<img src=x onerror=alert(1)>',
  ]);
  await canvas(page).dispatchEvent('wheel', { deltaX: -700 });
  await expect(page.locator('.scene-label')).toHaveText([
    'First',
    '<img src=x onerror=alert(1)>',
  ]);
  await expect(
    page.locator(
      '.canvas-svg img, .canvas-svg script, .canvas-svg foreignObject',
    ),
  ).toHaveCount(0);
});

test('resizing during a captured drag ends the gesture without a coordinate jump', async ({
  page,
}) => {
  await create(page);
  await page.getByRole('button', { name: 'Navigate', exact: true }).click();
  await canvas(page).scrollIntoViewIfNeeded();
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 80, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 100);
  await expect.poll(async () => (await camera(page)).x).toBe(-40);
  const before = await camera(page);
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(canvas(page)).not.toHaveClass(/panning/);
  await page.mouse.move(500, 400);
  await page.mouse.up();
  expect(await camera(page)).toEqual(before);
  await saved(page);
});
