import {
  startFixture,
  addFixture,
  expectAllInstalled,
  expectEmptyLibrary,
  gallery,
  marketButton,
  returnToProjects,
  useLocal,
  useTemplateButton,
} from './marketplace-local';
import { createHash } from 'node:crypto';
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from './download-test';
import { readFileSync } from 'node:fs';
import { activateOfficeMenu } from './office-menu-path';
import { importProject } from '../../packages/project/src/index';

async function saved(page: Page) {
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
}
async function exported(page: Page, waitForSave = true) {
  if (waitForSave) await saved(page);
  const pending = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download project', exact: true })
    .click();
  return importProject(
    new Uint8Array(readFileSync((await (await pending).path())!)),
  );
}
function card(page: Page, title: string) {
  return page
    .locator('.template-card')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
}
async function waitForOfflineSupport(page: Page) {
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
}
async function restartOffline(page: Page, context: BrowserContext) {
  await waitForOfflineSupport(page);
  // Firefox sends navigations through the network when Playwright request
  // interception is active. Allow the installed worker to serve this reload.
  await page.unroute('https://koxora.app/marketplace/**');
  await context.setOffline(true);
  await page.reload();
}
async function reachable(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  await expect(locator).toBeInViewport();
  expect(
    await locator.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(
        document.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
        ),
      );
    }),
  ).toBe(true);
}

test('the Marketplace replaces the bundled gallery and keeps a local library when offline', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Templates', exact: true }),
  ).toHaveCount(0);
  await gallery(page);
  await expect(page.locator('.market-browser')).not.toContainText(
    'My templates',
  );
  await expect(page.locator('.template-local')).toHaveCount(0);
  await expectEmptyLibrary(page);
  await expect(page.locator('.market-status')).toHaveCount(0);
  await marketButton(page, 'Discover').click();
  await expect(page.locator('.market-status')).toContainText('unavailable');
  await expect(page.locator('.market-tile')).toHaveCount(0);
  await expect(marketButton(page, 'Back to projects')).toHaveCount(0);
  await returnToProjects(page);
  await expect(page.locator('.start-project-row')).toHaveCount(0);
});

test('Marketplace search has one keyboard focus ring around the entire field', async ({
  page,
  browserName,
}) => {
  await page.goto('/');
  await gallery(page);
  const search = page.getByRole('searchbox', { name: 'Search Marketplace' });
  const field = page.locator('.market-search');
  async function checkRing() {
    await page.locator('.market-source').press('Tab');
    await expect(search).toBeFocused();
    await expect(search).toHaveCSS('outline-style', 'none');
    await expect(search).toHaveCSS('box-shadow', 'none');
    await expect(field).toHaveCSS('outline-style', 'solid');
    await expect(field).toHaveCSS('outline-width', '2px');
    const fill = await field.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    await expect(field).not.toHaveCSS('outline-color', fill);
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      colorScheme,
    );
    await checkRing();
  }
  if (browserName === 'chromium') {
    await page.emulateMedia({ forcedColors: 'active' });
    await checkRing();
  }
  await marketButton(page, 'Discover').focus();
  await expect(field).toHaveCSS('outline-style', 'none');
});

test('each use creates fresh ordinary editable content with standard duplication, deletion and history', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await startFixture(page, 'mindmap-radial');
  const original = await exported(page);
  const sheet = original.documents[0].pages[0];
  expect(sheet.nodes.length).toBeGreaterThan(3);
  expect(sheet.connections.length).toBeGreaterThan(2);
  expect(original.documents[0].domainModels).toEqual([]);
  await expect(
    page.getByRole('group', { name: 'Mind map tools', exact: true }),
  ).toHaveCount(0);
  const canvas = page.getByRole('region', {
    name: 'Interactive canvas',
    exact: true,
  });
  await canvas.focus();
  await page.keyboard.press('Control+a');
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Edit', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
  await expect(page.locator('[data-node-id]')).toHaveCount(
    sheet.nodes.length * 2,
  );
  await canvas.focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-node-id]')).toHaveCount(sheet.nodes.length);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('[data-node-id]')).toHaveCount(
    sheet.nodes.length * 2,
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('[data-node-id]')).toHaveCount(sheet.nodes.length);
  await saved(page);
  await gallery(page);
  await useLocal(page, 'mindmap-radial');
  const second = await exported(page);
  expect(second.manifest.projectId).not.toBe(original.manifest.projectId);
  expect(second.documents[0].pages[0].nodes.map((n) => n.content)).toEqual(
    sheet.nodes.map((n) => n.content),
  );
});

test('template browsing preserves unsaved work and using a template requires replacement confirmation', async ({
  page,
}) => {
  await page.goto('/');
  await gallery(page);
  await addFixture(page, 'planning-week');
  await returnToProjects(page);
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await saved(page);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Quota full', 'QuotaExceededError');
    };
  });
  await page
    .getByRole('textbox', { name: 'Project name', exact: true })
    .fill('Keep my current project');
  await page
    .getByRole('textbox', { name: 'Project name', exact: true })
    .press('Enter');
  await expect(page.getByRole('alert')).toContainText('Local storage');
  await gallery(page);
  await useLocal(page, 'planning-week');
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText('unsaved');
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  const retained = await exported(page, false);
  expect(retained.manifest.title).toBe('Keep my current project');
  expect(retained.documents[0].pages[0].nodes).toEqual([]);
  await returnToProjects(page);
  await expect(page.locator('.start-project-row.active')).toContainText(
    'Keep my current project',
  );
});

test('templates and created diagrams remain available after an offline restart', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await gallery(page);
  await addFixture(page, 'organization-team');
  await addFixture(page, 'flowchart-process');
  await useLocal(page, 'flowchart-process');
  const initial = await exported(page);
  await restartOffline(page, context);
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  expect((await exported(page)).documents).toEqual(initial.documents);
  await gallery(page);
  await useLocal(page, 'organization-team');
  const next = await exported(page);
  expect(next.manifest.title).toBe('Small team');
  expect(next.manifest.projectId).not.toBe(initial.manifest.projectId);
  expect(next.documents[0].domainModels).toEqual([]);
});

test('a saved local template is an offline snapshot with independent projects and explicit removal', async ({
  page,
  context,
}) => {
  const title = 'Reusable design review';
  const pages = page.getByRole('tablist', {
    name: 'Diagram pages',
    exact: true,
  });
  const addPage = page.getByRole('button', { name: 'Add page', exact: true });
  const projectName = page.getByRole('textbox', {
    name: 'Project name',
    exact: true,
  });
  const local = card(page, title);
  const useTemplate = local.getByRole('button', {
    name: `Use template: ${title}`,
    exact: true,
  });

  await page.goto('/');
  await startFixture(page, 'flowchart-process');
  await addPage.click();
  await expect(pages.getByRole('tab')).toHaveCount(2);
  await pages.getByRole('tab').first().click();
  const original = await exported(page);
  expect(original.documents[0].pages[0].connections.length).toBeGreaterThan(0);

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'File', exact: true })
    .click();
  await page.getByRole('menuitem', { name: /^Save as template/ }).click();
  const saveDialog = page.getByRole('dialog', {
    name: 'Save as template',
    exact: true,
  });
  const templateName = saveDialog.getByRole('textbox', {
    name: 'Template name',
    exact: true,
  });
  await expect(templateName).toBeFocused();
  await expect(templateName).toHaveValue('Simple process');
  await templateName.fill(title);
  await saveDialog.getByRole('button', { name: 'Save template' }).click();
  await expect(saveDialog).toHaveCount(0);
  await expect(projectName).toHaveValue('Simple process');

  // Later edits to the source must not leak into the saved snapshot.
  await addPage.click();
  await expect(pages.getByRole('tab')).toHaveCount(3);
  await saved(page);
  await restartOffline(page, context);
  await gallery(page);
  await expect(local).toBeVisible();
  await expect(card(page, 'Simple process')).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search Marketplace' });
  await search.fill('does not match');
  await expect(local).toHaveCount(0);
  await search.fill('design review');
  await useTemplate.click();

  const first = await exported(page);
  expect(first.manifest.title).toBe(title);
  expect(first.manifest.projectId).not.toBe(original.manifest.projectId);
  expect(first.documents).toEqual(original.documents);
  await addPage.click();
  await expect(pages.getByRole('tab')).toHaveCount(3);
  await projectName.fill('Edited from template');
  await projectName.press('Enter');
  await saved(page);

  await gallery(page);
  await useTemplate.click();
  const second = await exported(page);
  expect(second.manifest.projectId).not.toBe(first.manifest.projectId);
  expect(second.manifest.projectId).not.toBe(original.manifest.projectId);
  expect(second.documents).toEqual(original.documents);

  await gallery(page);
  const remove = local.getByRole('button', {
    name: `Delete template: ${title}`,
    exact: true,
  });
  const confirmation = page.getByRole('dialog', {
    name: 'Delete template',
    exact: true,
  });
  await remove.click();
  await expect(confirmation).toContainText(title);
  await confirmation
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(local).toBeVisible();
  await remove.click();
  await confirmation
    .getByRole('button', { name: 'Delete template', exact: true })
    .click();
  await expect(local).toHaveCount(0);
  await returnToProjects(page);
  for (const name of ['Simple process', 'Edited from template', title])
    await expect(
      page.getByRole('heading', { name, exact: true }),
    ).toBeVisible();
});

test('the German template flow captures edits even when project autosave fails', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de' }),
    );
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Neues Projekt', exact: true })
    .click();
  await expect(page.locator('.save-status')).toHaveText(
    'Auf diesem Gerät gespeichert',
  );
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'projects')
        throw new DOMException('Project write failed', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
  await page.getByRole('button', { name: 'Seite hinzufügen' }).click();
  await expect(page.getByRole('alert')).toContainText('Lokaler Speicher');
  await page.getByRole('menuitem', { name: 'Datei', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Als Vorlage speichern…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Als Vorlage speichern' });
  const name = dialog.getByRole('textbox', { name: 'Vorlagenname' });
  await name.fill('Teamplanung');
  await name.press('Enter');
  await expect(dialog).toHaveCount(0);

  await gallery(
    page,
    JSON.parse(readFileSync('packages/i18n/src/locales/de.json', 'utf8')),
  );
  const local = card(page, 'Teamplanung');
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: 'Projektvorlagen',
      exact: true,
    }),
  ).toBeVisible();
  await expect(local).toContainText('Seiten: 2');
  await local
    .getByRole('button', { name: 'Vorlage verwenden: Teamplanung' })
    .click();
  await expect(page.getByRole('dialog')).toContainText(
    'Ungespeicherte Änderungen',
  );
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Abbrechen' })
    .click();
  await expect(local).toBeVisible();
});

for (const locale of ['en', 'de'])
  for (const width of [800, 390]) {
    test(`local Marketplace search, import and use remain reachable at ${width}px and 200% in ${locale}`, async ({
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
      await page.setViewportSize({ width, height: 600 });
      await page.goto('/');
      const entry = page.locator('.start-actions').getByRole('button', {
        name: messages['marketplace.title'],
        exact: true,
      });
      await reachable(entry);
      await page.route('https://koxora.app/marketplace/**', (r) => r.abort());
      await entry.click();
      const search = page.getByRole('searchbox', {
        name: messages['marketplace.search'],
        exact: true,
      });
      const local = marketButton(page, messages['marketplace.library']);
      const heading = page.locator('.market-browser h1');
      await expect(heading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(
        await heading.evaluate(
          (title) =>
            title.getBoundingClientRect().height /
            parseFloat(getComputedStyle(title).lineHeight),
        ),
      ).toBeLessThan(1.1);
      await reachable(search);
      await search.focus();
      await expect(search).toHaveCSS('outline-style', 'none');
      await expect(page.locator('.market-search')).toHaveCSS(
        'outline-width',
        '3px',
      );
      await returnToProjects(page, messages);
      await entry.click();
      await reachable(local);
      await local.click();
      await addFixture(page, 'mindmap-study', messages);
      await search.fill(messages['templates.mindmap-study.title']);
      await expect(page.locator('.template-card')).toHaveCount(1);
      const use = useTemplateButton(page, 'mindmap-study', messages);
      await reachable(use);
      await use.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.interactive-canvas')).toBeVisible();
      // The renderer culls offscreen nodes; fit the entire starter before counting it.
      await page
        .getByRole('button', { name: messages['canvas.fit'], exact: true })
        .click();
      await expect(page.locator('[data-node-id]')).toHaveCount(5);
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  }

test('template files round-trip offline without replacing the open project or a namesake', async ({
  page,
  context,
}) => {
  const file = 'tests/assets/marketplace/office-1-en.template.koxora';
  const original = await importProject(new Uint8Array(readFileSync(file)));
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await saved(page);
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  const projectName = page.getByRole('textbox', {
    name: 'Project name',
    exact: true,
  });
  await projectName.fill('Keep this project');
  await expect(projectName).toHaveValue('Keep this project');
  await projectName.press('Enter');
  await saved(page);
  await gallery(page);
  await waitForOfflineSupport(page);
  await context.setOffline(true);
  const input = page.locator('.market-browser input[type=file]');
  const dialog = page.getByRole('dialog', { name: 'Import template' });
  const copies = page.locator('.template-local .template-card');
  await expect(input).toBeEnabled();
  await input.setInputFiles(file);
  await expect(dialog).toContainText('Office network');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(copies).toHaveCount(0);
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: 'invalid.koxora',
    mimeType: 'application/zip',
    buffer: Buffer.from('bad'),
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(copies).toHaveCount(0);
  for (const count of [1, 2]) {
    await expect(input).toBeEnabled();
    await input.setInputFiles(file);
    await dialog.getByRole('button', { name: 'Save template' }).click();
    await expect(copies).toHaveCount(count);
  }
  const exportButton = copies
    .first()
    .getByRole('button', { name: /Export template/ });
  await exportButton.click();
  const confirm = page.getByRole('dialog', { name: 'Export template' });
  await expect(confirm).toContainText('embedded files');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await exportButton.click();
  const pending = page.waitForEvent('download');
  await confirm.getByRole('button', { name: 'Export template' }).click();
  const result = await pending;
  // WebKit normalizes spaces in the filename supplied to the browser.
  expect(result.suggestedFilename()).toMatch(
    /^Office[ _]network\.template\.koxora$/,
  );
  const bytes = readFileSync((await result.path())!);
  const snapshot = await importProject(new Uint8Array(bytes));
  expect(snapshot.documents).toEqual(original.documents);
  expect(snapshot.manifest.projectId).not.toBe(original.manifest.projectId);
  // The download can complete before the Marketplace releases the export lock.
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: result.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: bytes,
  });
  await dialog.getByRole('button', { name: 'Save template' }).click();
  await expect(copies).toHaveCount(3);
  await returnToProjects(page);
  await expect(
    page.getByRole('heading', { name: 'Keep this project', exact: true }),
  ).toBeVisible();
  await restartOffline(page, context);
  await gallery(page);
  await expect(copies).toHaveCount(3);
  await copies
    .first()
    .getByRole('button', { name: /Use template/ })
    .click();
  const newProject = await exported(page);
  expect(newProject.manifest.projectId).not.toBe(snapshot.manifest.projectId);
  expect(newProject.documents[0].pages[0].connections).toHaveLength(4);
});

// A worker claiming the page can bypass Playwright's route handlers in
// WebKit. Only these simulated servers must see catalog and download requests.
// The offline restart tests above keep the production worker enabled.
const it = test.extend({ serviceWorkers: 'block' });

it('Marketplace downloads only selected public files, verifies their bytes and asks before adding a project', async ({
  page,
}) => {
  const requests: string[] = [];
  let altered = true;
  await page.route('https://koxora.app/marketplace/**', async (route) => {
    if (route.request().url().endsWith('/studio-0.5.json'))
      return route.fulfill({
        status: 404,
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    const req = route.request();
    expect(req.method()).toBe('GET');
    expect(req.postData()).toBeNull();
    expect(req.headers().referer).toBeUndefined();
    const name = new URL(req.url()).pathname.split('/').pop()!;
    requests.push(name);
    const body =
      name === 'studio-0.4.json'
        ? readFileSync('tests/assets/marketplace/catalog.json')
        : name.endsWith('.png')
          ? readFileSync('tests/assets/marketplace/' + name)
          : altered
            ? Buffer.from('modified')
            : readFileSync('tests/assets/marketplace/' + name);
    await route.fulfill({
      body,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page.goto('/');
  expect(requests).toEqual([]);
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'File', exact: true })
    .click();
  await page
    .getByRole('menuitem', { name: 'Marketplace', exact: true })
    .click();
  await expect(page.locator('.market-art img').first()).toBeVisible();
  await page.locator('.market-art').last().scrollIntoViewIfNeeded();
  await expect(page.locator('.market-art img')).toHaveCount(2);
  expect(requests[0]).toBe('studio-0.4.json');
  expect(requests).toHaveLength(3);
  const publisher = page.locator('.market-credit').first();
  await expect(publisher.locator('summary')).toContainText('By Koxora');
  await expect(publisher.locator('.market-badge')).toHaveText('Official');
  await publisher.locator('summary').press('Enter');
  await expect(publisher.locator('small')).toContainText(
    'office-1-en.template.koxora',
  );
  await publisher.locator('summary').press('Enter');
  const search = page.getByRole('searchbox', { name: 'Search Marketplace' });
  await search.fill('server');
  await expect(page.locator('.market-tile')).toHaveCount(1);
  const offer = page.getByRole('button', {
    name: /Get template.*Server network/,
  });
  await offer.click();
  await expect(page.getByRole('alert')).toContainText('verify');
  await expect(page.locator('.template-local')).toHaveCount(0);
  altered = false;
  await offer.click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Save template' })
    .click();
  await expectAllInstalled(page);
  await marketButton(page, 'Installed').click();
  await expect(search).toHaveValue('');
  await expect(page.locator('.template-local')).toContainText('Server network');
  expect(requests.filter((name) => name.endsWith('.koxora'))).toEqual([
    'servers-1-en.template.koxora',
    'servers-1-en.template.koxora',
  ]);
});

it('Marketplace handles an unavailable feed, picks up server changes, and applies languages and appearances only on confirmation', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const style = {
    version: 1,
    name: 'Ocean',
    accent: '#536ad4',
    surface: '#64cccc',
    brightness: 66,
    contrast: 44,
  };
  const lang = readFileSync('docs/examples/language-pack.fr-CA.json');
  const files = new Map([
    ['ocean.appearance.json', Buffer.from(JSON.stringify(style))],
    ['fr-CA.json', lang],
  ]);
  function descriptor(file: string) {
    const bytes = files.get(file)!;
    return {
      file,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }
  const catalog = {
    schema: 1,
    publishers: [
      { id: 'one', name: 'First artist', status: 'community' },
      { id: 'two', name: 'Second artist', status: 'verified' },
    ],
    items: [
      {
        ...descriptor('ocean.appearance.json'),
        publisher: 'one',
        kind: 'appearance',
        id: 'ocean',
        preview: style,
      },
      {
        ...descriptor('fr-CA.json'),
        publisher: 'two',
        kind: 'language',
        id: 'fr-ca',
        locale: 'fr-CA',
        count: 6,
        preview: 'Nouveau projet',
      },
    ],
  };
  const downloads: string[] = [];
  let available = false;
  await page.route('https://koxora.app/marketplace/**', async (route) => {
    if (route.request().url().endsWith('/studio-0.5.json'))
      return route.fulfill({
        status: 404,
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    if (!available) return route.abort();
    const name = new URL(route.request().url()).pathname.split('/').pop()!;
    if (files.has(name)) downloads.push(name);
    await route.fulfill({
      body:
        name === 'studio-0.4.json' ? JSON.stringify(catalog) : files.get(name),
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page.goto('/');
  const personal = { ...style, name: 'Keep me', brightness: 1 };
  await page.evaluate(
    (customPalette) =>
      localStorage.setItem(
        'koxora.preferences.v1',
        JSON.stringify({ palette: 'custom', customPalette }),
      ),
    personal,
  );
  await page.reload();
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'File', exact: true })
    .click();
  await page
    .getByRole('menuitem', { name: 'Marketplace', exact: true })
    .click();
  await expect(page.locator('.market-status')).toContainText('unavailable');
  await expect(page.locator('.market-tile')).toHaveCount(0);
  await expect(page.locator('.market-status [role=alert]')).toContainText(
    'koxora.app',
  );
  await marketButton(page, 'Installed').click();
  await expect(page.locator('.market-status')).toHaveCount(0);
  await expectEmptyLibrary(page);
  await marketButton(page, 'Discover').click();
  available = true;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('.market-tile')).toHaveCount(2);
  await expect(page.locator('.market-credit .market-badge')).toHaveText(
    'Verified',
  );
  await expect(
    page
      .locator('.market-credit')
      .filter({ hasText: 'First artist' })
      .locator('.market-badge'),
  ).toHaveCount(0);
  await page.locator('.market-tile:has(.market-sample) .market-star').click();
  await page.locator('.market-tile:has(.market-style) .market-star').click();
  await page.getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(page.locator('.market-star[aria-pressed=true]')).toHaveCount(2);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  const apply = page.getByRole('button', { name: /Apply palette.*Ocean/ });
  await apply.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'custom');
  await expect(dialog).toHaveCount(0);
  await expect(apply).toBeEnabled();
  await apply.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-palette',
    'marketplace',
  );
  await expect(marketButton(page, 'Discover')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.market-style')).toHaveCount(0);
  await expect(page.locator('.market-tile')).toHaveCount(1);
  const install = page.locator('.market-tile:has(.market-sample) .market-get');
  await expect(dialog).toHaveCount(0);
  await expect(install).toBeEnabled();
  await install.click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(dialog).toHaveCount(0);
  await expect(install).toBeEnabled();
  await install.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Install' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA');
  await expectAllInstalled(page);
  await marketButton(page, 'Favorites').click();
  await expectAllInstalled(page);
  await marketButton(page, 'Installed').click();
  await expect(marketButton(page, 'Favorites')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.market-tile')).toHaveCount(2);
  await expect(
    page.locator('.market-tile').getByRole('button', { name: /^Active · / }),
  ).toHaveCount(2);
  await marketButton(page, 'All').click();
  const search = page.getByRole('searchbox', { name: 'Search Marketplace' });
  await search.fill('Ocean');
  await expect(page.locator('.market-tile')).toHaveCount(1);
  await expect(marketButton(page, 'Active · Ocean')).toBeDisabled();
  await search.fill('fr-CA');
  await expect(page.locator('.market-tile')).toHaveCount(1);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Languages', exact: true }),
  ).toBeVisible();
  await search.clear();
  expect(downloads).toEqual([
    'ocean.appearance.json',
    'ocean.appearance.json',
    'fr-CA.json',
    'fr-CA.json',
  ]);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA');
  await expect(page.locator('body')).toHaveAttribute(
    'data-palette',
    'marketplace',
  );
  await expect(
    page.getByRole('button', { name: 'Nouveau projet', exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('koxora.preferences.v1')!),
    ),
  ).toMatchObject({ customPalette: personal, marketplacePalette: style });
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('koxora.languages.v1')!);
    const custom = JSON.parse(data[0]);
    custom.messages['project.create'] = 'Projet local';
    localStorage.setItem(
      'koxora.languages.v1',
      JSON.stringify([JSON.stringify(custom)]),
    );
    const key = 'koxora.preferences.v1';
    const preferences = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(
      key,
      JSON.stringify({ ...preferences, guiScale: 200, accessibility: true }),
    );
  });
  await page.setViewportSize({ width: 390, height: 600 });
  await page.reload();
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'File', exact: true })
    .click();
  await page
    .getByRole('menuitem', { name: 'Marketplace', exact: true })
    .click();
  await expect(page.locator('.market-tile [role=status]')).toContainText(
    'different',
  );
  await expect(page.locator('.market-tile')).toHaveCount(1);
  await expect(
    page.locator('.market-tile:has(.market-sample) .market-get'),
  ).toHaveCount(0);
  await marketButton(page, 'Installed').click();
  await expect(page.locator('.market-tile')).toHaveCount(2);
  await expect(marketButton(page, 'Remove Français (Canada)')).toBeVisible();
  const preview = page.locator('.market-style');
  await expect(preview).toBeVisible();
  expect(
    await preview.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await marketButton(page, 'Favorites').click();
  await expect(page.locator('.market-tile')).toHaveCount(1);
  await expect(marketButton(page, 'Active · Ocean')).toBeDisabled();
  expect(
    await page.evaluate(() => localStorage.getItem('koxora.languages.v1')),
  ).toContain('Projet local');
});

it('favorites persist across tabs, stay removable offline and never grant a download or a badge', async ({
  page,
  context,
}) => {
  let available = true;
  const downloads: string[] = [];
  await context.route('https://koxora.app/marketplace/**', async (route) => {
    if (route.request().url().endsWith('/studio-0.5.json'))
      return route.fulfill({
        status: 404,
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    if (!available) return route.abort();
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    if (file.endsWith('.koxora')) downloads.push(file);
    await route.fulfill({
      body: readFileSync(
        'tests/assets/marketplace/' +
          (file === 'studio-0.4.json' ? 'catalog.json' : file),
      ),
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  const open = async (p: Page) => {
    await p.goto('/');
    await activateOfficeMenu(p, 'File', 'Marketplace');
  };
  await open(page);
  const second = await context.newPage();
  await open(second);
  const favorites = (p: Page) =>
    p.getByRole('button', { name: 'Favorites', exact: true });
  await favorites(second).click();
  await expect(second.locator('.market-browser')).toContainText('Use the star');
  await page
    .getByRole('button', { name: 'Add Office network to favorites' })
    .press('Enter');
  await expect(second.locator('.market-tile')).toHaveCount(1);
  await expect(second.locator('.market-star')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await second.close();
  available = false;
  await open(page);
  await favorites(page).click();
  await expect(page.locator('.market-status [role=alert]')).toContainText(
    'koxora.app',
  );
  await expect(page.locator('.market-missing')).toContainText('Office network');
  await expect(page.locator('.market-get,.market-badge')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Remove Office network from favorites' })
    .click();
  await expect(page.locator('.market-missing')).toHaveCount(0);
  available = true;
  const next = page.waitForResponse(
    'https://koxora.app/marketplace/studio-0.4.json',
  );
  await page.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
  expect((await next).ok()).toBe(true);
  await expect(page.locator('.market-browser')).toContainText('Use the star');
  expect(downloads).toEqual([]);
});

it('Marketplace card actions, headings and favorite label stay aligned when a title wraps', async ({
  page,
}) => {
  const data = JSON.parse(
    readFileSync('tests/assets/marketplace/catalog.json', 'utf8'),
  );
  data.items[1].title =
    'Server network with switches, local storage, office computers and an internet gateway';
  await page.route('https://koxora.app/marketplace/**', (route) => {
    if (route.request().url().endsWith('/studio-0.5.json'))
      return route.fulfill({
        status: 404,
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    return route.fulfill({
      body:
        file === 'studio-0.4.json'
          ? JSON.stringify(data)
          : readFileSync('tests/assets/marketplace/' + file),
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  const tiles = page.locator('.market-tile');
  await expect(tiles).toHaveCount(2);
  for (const width of [1440, 1120, 390]) {
    await page.setViewportSize({ width, height: 960 });
    await page.evaluate(() => document.fonts.ready);
    const results = await tiles.evaluateAll((cards) =>
      cards.map((card) => {
        const y = (selector: string) =>
          Math.round(card.querySelector(selector)!.getBoundingClientRect().top);
        return [y('h3'), y('small'), y('.market-get'), y('summary')];
      }),
    );
    for (const [heading, details, action, byline] of results) {
      expect(heading).toBeLessThan(details);
      expect(details).toBeLessThan(action);
      expect(action).toBeLessThan(byline);
    }
    if (width >= 1120) expect(results[0]).toEqual(results[1]);
    const favorites = page.getByRole('button', {
      name: 'Favorites',
      exact: true,
    });
    const star = await favorites.locator('svg').boundingBox();
    const label = await favorites.boundingBox();
    expect(
      Math.abs(star!.y + star!.height / 2 - label!.y - label!.height / 2),
    ).toBeLessThan(2);
  }
});
