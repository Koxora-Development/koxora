import { libraryCategories } from '../../packages/studio/src/library-preferences';
import { expect, test, type Locator, type Page } from './download-test';
import { readFileSync } from 'node:fs';
import { activateOfficeMenu } from './office-menu-path';
import { importProject } from '../../packages/project/src/index';

const palette = (page: Page) =>
  page.getByRole('toolbar', { name: 'Diagram tools', exact: true });
const canvas = (page: Page) =>
  page.getByRole('region', { name: 'Interactive canvas', exact: true });
async function saved(page: Page) {
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
}
async function exported(page: Page) {
  await saved(page);
  const pending = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download project', exact: true })
    .click();
  return importProject(
    new Uint8Array(readFileSync((await (await pending).path())!)),
  );
}
async function worldPoint(page: Page, x: number, y: number) {
  await canvas(page).scrollIntoViewIfNeeded();
  const box = (await canvas(page).boundingBox())!;
  const camera = JSON.parse((await canvas(page).getAttribute('data-camera'))!);
  return {
    x: box.x + box.width / 2 + (x - camera.x) * camera.zoom,
    y: box.y + box.height / 2 + (y - camera.y) * camera.zoom,
  };
}
async function reachable(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  await expect(locator).toBeInViewport();
  expect(
    await locator.evaluate((element) => {
      const r = element.getBoundingClientRect();
      return element.contains(
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      );
    }),
  ).toBe(true);
}
async function transform(page: Page, label: string) {
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Format', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Transform', exact: true }).click();
  await page.getByRole('menuitem', { name: label, exact: true }).click();
}

async function revealLibraries(page: Page) {
  await page.locator('[data-ribbon-tab="shapes"]').click();
  if (!(await page.locator('.ribbon-shape-filters').isVisible()))
    await page.locator('.ribbon-filter-toggle').click();
}

async function chooseCategories(page: Page, values: string[], locale = 'en') {
  await revealLibraries(page);
  const messages: Record<string, string> = JSON.parse(
    readFileSync(`packages/i18n/src/locales/${locale}.json`, 'utf8'),
  );
  await page
    .getByRole('button', {
      name: messages['palette.chooseCategories'],
      exact: true,
    })
    .click();
  const dialog = page.getByRole('dialog', {
    name: messages['palette.categoriesTitle'],
    exact: true,
  });
  await dialog
    .getByRole('button', {
      name: messages['palette.clearCategories'],
      exact: true,
    })
    .click();
  for (const value of values)
    await dialog
      .getByRole('checkbox', {
        name: messages[`palette.category.${value}`],
        exact: true,
      })
      .check();
  await dialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
}

test('element categories and search preserve navigation and do not leave hidden insertion tools armed', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const search = page.getByRole('searchbox', {
    name: 'Search elements',
    exact: true,
  });
  await expect(
    palette(page).locator('[data-library-kind]').first(),
  ).toHaveAttribute('data-library-kind', 'text');
  await chooseCategories(page, ['symbols']);
  await expect(
    palette(page).getByRole('button', { name: 'Cloud', exact: true }),
  ).toBeVisible();
  await expect(
    palette(page).getByRole('button', { name: 'Document', exact: true }),
  ).toHaveCount(0);
  await palette(page)
    .getByRole('button', { name: 'Cloud', exact: true })
    .click();
  await chooseCategories(page, ['flowchart']);
  await expect(
    palette(page).getByRole('button', { name: 'Select', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await search.fill('database');
  await expect(
    palette(page).locator('[data-library-kind^="icon-"]'),
  ).toHaveCount(0);
  await page
    .getByRole('combobox', { name: 'Show library', exact: true })
    .selectOption('flowchart');
  await expect(palette(page).getByRole('button')).toHaveCount(3);
  await expect(
    palette(page).getByRole('button', {
      name: 'Database / cylinder',
      exact: true,
    }),
  ).toBeVisible();
  await search.focus();
  await page.keyboard.press('Home');
  await expect(search).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(search).toBeFocused();
  await search.fill('no-such-element');
  await expect(palette(page).getByRole('button')).toHaveCount(2);
  await expect(
    palette(page).getByRole('button', { name: 'Select', exact: true }),
  ).toBeVisible();
  await expect(
    palette(page).getByRole('button', { name: 'Navigate', exact: true }),
  ).toBeVisible();
  await search.fill('');
  await search.fill('freehand');
  await expect(palette(page).locator('[data-library-kind]')).toHaveCount(0);
  await search.fill('');
  await chooseCategories(page, ['symbols']);
  await palette(page)
    .getByRole('button', { name: 'Select', exact: true })
    .focus();
  await page.keyboard.press('End');
  await expect(palette(page).getByRole('button').last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(
    palette(page).getByRole('button', { name: 'Select', exact: true }),
  ).toBeFocused();
});

test('new document, database and note elements support ordinary movement, transforms, history and portable reopening', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const search = page.getByRole('searchbox', {
    name: 'Search elements',
    exact: true,
  });
  for (const [label, x] of [
    ['Document', -250],
    ['Database / cylinder', 0],
    ['Note', 250],
  ] as const) {
    await search.fill(label);
    await palette(page)
      .getByRole('button', { name: label, exact: true })
      .click();
    const point = await worldPoint(page, x, 0);
    await page.mouse.click(point.x, point.y);
  }
  await search.fill('');
  const initial = await exported(page);
  const nodes = initial.documents[0].pages[0].nodes;
  expect(nodes.map((n) => n.kind)).toEqual(['document', 'database', 'note']);
  const doc = page.locator(`[data-node-id="${nodes[0].id}"]`);
  await doc.click();
  const point = await worldPoint(page, -250, 0);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 35, point.y + 45, { steps: 5 });
  await page.mouse.up();
  await transform(page, 'Rotate 90° clockwise');
  await transform(page, 'Mirror horizontally');
  await expect(doc.locator('.scene-node')).toHaveAttribute(
    'transform',
    /scale\(-1 1\)/,
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(doc.locator('.scene-node')).toHaveAttribute(
    'transform',
    /scale\(1 1\)/,
  );
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  const edited = await exported(page);
  expect(edited.documents[0].pages[0].nodes[0].geometry).toMatchObject({
    rotation: 90,
    flipX: true,
  });
  expect(edited.documents[0].pages[0].nodes[0].geometry.x).not.toBe(
    nodes[0].geometry.x,
  );
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  expect((await exported(page)).documents).toEqual(edited.documents);
});

for (const locale of ['en', 'de'])
  test(`categorized elements retain localized/English search and reachable canvas controls at 390px/200% in ${locale}`, async ({
    page,
  }) => {
    const messages: Record<string, string> = JSON.parse(
      readFileSync(`packages/i18n/src/locales/${locale}.json`, 'utf8'),
    );
    await page.addInitScript(
      (language) =>
        localStorage.setItem(
          'koxora.preferences.v1',
          JSON.stringify({
            locale: language,
            theme: 'dark',
            guiScale: 200,
            accessibility: true,
          }),
        ),
      locale,
    );
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto('/');
    await page
      .getByRole('button', { name: messages['project.create'], exact: true })
      .click();
    const search = page.getByRole('searchbox', {
      name: messages['palette.search'],
      exact: true,
    });
    const category = page.getByRole('button', {
      name: messages['palette.chooseCategories'],
      exact: true,
    });
    await revealLibraries(page);
    await reachable(category);
    await chooseCategories(page, ['flowchart'], locale);
    await reachable(search);
    await search.fill('database');
    const tools = page.getByRole('toolbar', {
      name: messages['diagram.tools'],
      exact: true,
    });
    const database = tools.getByRole('button', {
      name: messages['shape.database'],
      exact: true,
    });
    await reachable(database);
    await search.fill(messages['shape.database'].split(' / ')[0]);
    await expect(database).toBeVisible();
    for (const key of ['diagram.select', 'diagram.pan'])
      await reachable(
        tools.getByRole('button', { name: messages[key], exact: true }),
      );
    for (const key of [
      'canvas.zoomOut',
      'canvas.zoomIn',
      'canvas.fit',
      'canvas.grid',
    ])
      await reachable(
        page.getByRole('button', { name: messages[key], exact: true }),
      );
    await page.locator('.interactive-canvas').scrollIntoViewIfNeeded();
    expect(
      (await page.locator('.interactive-canvas').boundingBox())!.height,
    ).toBeGreaterThanOrEqual(160);
  });

test('category selection updates live, combines libraries and restores remembered choices', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await chooseCategories(page, ['basic', 'symbols']);
  await expect(
    palette(page).getByRole('button', { name: 'Rectangle', exact: true }),
  ).toHaveCount(1);
  // Enabled libraries span responsive pages; jump directly to Symbols.
  await revealLibraries(page);
  await page
    .getByRole('combobox', { name: 'Show library', exact: true })
    .selectOption('symbols');
  await expect(
    palette(page).getByRole('button', { name: 'Cloud', exact: true }),
  ).toBeVisible();
  await expect(
    palette(page).getByRole('button', { name: 'Document', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Categories…', exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Element categories',
    exact: true,
  });
  await dialog
    .getByRole('button', { name: 'Clear selection', exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(palette(page).getByRole('button')).toHaveCount(2);
  await chooseCategories(page, []);
  await expect(palette(page).getByRole('button')).toHaveCount(2);
  await page
    .getByRole('button', { name: 'Browse elements…', exact: true })
    .click();
  const empty = page.getByRole('dialog', {
    name: 'Element library',
    exact: true,
  });
  await expect(
    empty.getByRole('combobox', { name: 'Element category', exact: true }),
  ).toBeEnabled();
  await expect(empty.locator('[data-library-kind]')).toHaveCount(48);
  await expect(empty.locator('optgroup option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await chooseCategories(page, ['basic', 'symbols']);
  await page
    .getByRole('button', { name: 'Browse elements…', exact: true })
    .click();
  const browser = page.getByRole('dialog', {
    name: 'Element library',
    exact: true,
  });
  const category = browser.getByRole('combobox', {
    name: 'Element category',
    exact: true,
  });
  await expect(category.locator('option:checked')).toHaveText('All elements');
  await expect(category.locator(':scope > option')).toHaveCount(
    libraryCategories.length + 1,
  );
  await expect(category.locator('option[value="uml"]')).toHaveCount(1);
  await expect(category.locator('optgroup option')).toHaveCount(0);
  await category.selectOption('basic');
  await browser
    .getByRole('searchbox', { name: 'Search elements', exact: true })
    .fill('cloud');
  await expect(browser.getByRole('status')).toHaveText('0 elements');
  await category.selectOption('symbols');
  await browser.getByRole('button', { name: 'Cloud', exact: true }).click();
  await expect(browser).toHaveCount(0);
  await expect(
    palette(page).getByRole('button', { name: 'Cloud', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await saved(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  // Enabled libraries span responsive pages; jump directly to Symbols.
  await revealLibraries(page);
  await page
    .getByRole('combobox', { name: 'Show library', exact: true })
    .selectOption('symbols');
  await expect(
    palette(page).getByRole('button', { name: 'Cloud', exact: true }),
  ).toBeVisible();
  await expect(
    palette(page).getByRole('button', { name: 'Document', exact: true }),
  ).toHaveCount(0);
});

test('both browsers and the ribbon search the same catalog without changing quick categories', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 890 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await chooseCategories(page, []);
  await context.setOffline(true);
  const strip = page.locator('.compact-tool-ribbon');
  const search = strip.getByRole('searchbox');
  const filter = strip.getByRole('combobox');
  await expect(palette(page).getByRole('button')).toHaveCount(2);
  await search.fill('firewall');
  await expect(
    palette(page).locator('[data-library-kind="firewall"]'),
  ).toBeVisible();
  await search.fill('Iconoir heart');
  await expect(palette(page).locator('[data-library-kind]')).toHaveCount(0);
  await strip.getByRole('button', { name: 'Categories…', exact: true }).click();
  await page
    .getByRole('button', { name: 'External icon libraries', exact: true })
    .click();
  const providers = page.getByRole('dialog', {
    name: 'External icon libraries',
  });
  await expect(providers.getByRole('checkbox')).toHaveCount(16);
  await expect(providers.getByRole('checkbox', { checked: true })).toHaveCount(
    0,
  );
  await providers
    .getByRole('checkbox', { name: 'Iconoir', exact: true })
    .check();
  await providers
    .getByRole('checkbox', { name: 'Feather', exact: true })
    .check();
  await providers.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Element categories' })
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await expect(filter.locator('optgroup option')).toHaveCount(3);
  await expect(filter.locator('option:checked')).toHaveText('All libraries');
  const heart = '[data-library-kind="icon-iconoir-regular-heart"]';
  await expect(palette(page).locator(heart)).toBeVisible();
  const total = await strip.locator('.element-results').innerText();
  await strip
    .getByRole('button', { name: 'Browse elements…', exact: true })
    .click();
  const dialog = page.locator('.element-browser-dialog');
  await expect(dialog.getByRole('searchbox')).toHaveValue('Iconoir heart');
  await expect(dialog.getByRole('status')).toHaveText(total);
  const kinds = () =>
    dialog
      .locator('[data-library-kind]')
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute('data-library-kind')),
      );
  const first = await kinds();
  expect(first).toContain('icon-iconoir-regular-heart');
  expect(first).toContain('icon-iconoir-solid-heart');
  await dialog.getByRole('searchbox').clear();
  const fullCount = await dialog.getByRole('status').innerText();
  await page.keyboard.press('Escape');
  await activateOfficeMenu(page, 'Insert', 'Shapes and symbols…');
  await expect(dialog.getByRole('status')).toHaveText(fullCount);
  await dialog.getByRole('searchbox').fill('heart Iconoir');
  await expect(dialog.getByRole('status')).toHaveText(total);
  expect(await kinds()).toEqual(first);
  await page.keyboard.press('Escape');
  await palette(page).locator(heart).click();
  await filter.selectOption('feather');
  await expect(palette(page).locator(heart)).toHaveCount(0);
  await expect(
    palette(page).getByRole('button', { name: 'Select', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await search.fill('heart');
  await expect(
    palette(page).locator('[data-library-kind="icon-feather-heart"]'),
  ).toBeVisible();
  await strip
    .getByRole('button', { name: 'Browse elements…', exact: true })
    .click();
  await dialog
    .getByRole('button', { name: 'External icon libraries', exact: true })
    .click();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('combobox')).toHaveValue('feather');
  await page.keyboard.press('Escape');
  await palette(page)
    .locator('[data-library-kind="icon-feather-heart"]')
    .click();
  await page.locator('[data-ribbon-tab="connections"]').click();
  await activateOfficeMenu(page, 'Insert', 'Shapes and symbols…');
  await dialog.getByRole('combobox').selectOption('feather');
  await dialog
    .getByRole('button', { name: 'External icon libraries', exact: true })
    .click();
  await providers
    .getByRole('button', { name: 'Clear selection', exact: true })
    .click();
  await providers.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog.getByRole('combobox')).toHaveValue('all');
  await page.keyboard.press('Escape');
  await revealLibraries(page);
  await expect(
    palette(page).getByRole('button', { name: 'Select', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(filter).toHaveValue('all');
  await search.clear();
  await expect(palette(page).getByRole('button')).toHaveCount(2);
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('koxora.element-libraries.v1')!),
    ),
  ).toEqual({ version: 1, selected: [] });
});

for (const locale of ['en', 'de']) {
  test(
    'category Close stays visible and clickable at all scroll positions in ' +
      locale,
    async ({ page }) => {
      const messages = JSON.parse(
        readFileSync('packages/i18n/src/locales/' + locale + '.json', 'utf8'),
      );
      for (const [width, height, guiScale] of [
        [1280, 720, 100],
        [390, 600, 200],
      ]) {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await page.evaluate(
          (prefs) =>
            localStorage.setItem(
              'koxora.preferences.v1',
              JSON.stringify(prefs),
            ),
          { locale, guiScale },
        );
        await page.reload();
        await page
          .getByRole('button', {
            name: messages['project.create'],
            exact: true,
          })
          .click();
        await expect(paletteFirst(page)).toHaveAttribute(
          'data-library-kind',
          'text',
        );
        await revealLibraries(page);
        const opener = page.getByRole('button', {
          name: messages['palette.chooseCategories'],
          exact: true,
        });
        await opener.focus();
        await opener.press('Enter');
        const dialog = page.locator('.shape-categories-dialog');
        const close = dialog.getByRole('button', {
          name: messages['office.close'],
          exact: true,
        });
        await expect(close).toBeVisible();
        for (const ratio of [0, 0.5, 1]) {
          const bounds = await dialog
            .locator('.category-scroll')
            .evaluate((el, progress) => {
              el.scrollTop = progress * (el.scrollHeight - el.clientHeight);
              return el.scrollWidth - el.clientWidth;
            }, ratio);
          expect(bounds).toBeLessThanOrEqual(1);
          await expect(close).toBeInViewport({ ratio: 0.99 });
          expect(
            await close.evaluate((el) => {
              const r = el.getBoundingClientRect();
              return el.contains(
                document.elementFromPoint(
                  r.x + r.width / 2,
                  r.y + r.height / 2,
                ),
              );
            }),
          ).toBe(true);
        }
        await close.click();
        await expect(opener).toBeFocused();
        await opener.press('Enter');
        await expect(dialog).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(opener).toBeFocused();
      }
    },
  );
}
function paletteFirst(page: Page) {
  return page.locator('.shape-palette [data-library-kind]').first();
}
