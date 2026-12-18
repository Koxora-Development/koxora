import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { importProject } from '../../packages/project/src/index';

test('standalone Studio has install icons and starts offline with its manifest', async ({
  page,
  context,
  browserName,
}) => {
  await page.goto('/');
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, {
          once: true,
        }),
      );
  });
  if (browserName === 'chromium') {
    const session = await context.newCDPSession(page);
    const { errors } = await session.send('Page.getAppManifest');
    expect(errors.filter((e) => e.critical)).toEqual([]);
    const { installabilityErrors } = await session.send(
      'Page.getInstallabilityErrors',
    );
    // Playwright creates a private context. Installation itself requires a regular profile.
    expect(
      installabilityErrors.filter((e) => e.errorId !== 'in-incognito'),
    ).toEqual([]);
    await session.detach();
  }
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'New project', exact: true }),
  ).toBeVisible();
  const info = await page.evaluate(async (url) => {
    const response = await fetch(url);
    const data = await response.json();
    const icons = await Promise.all(
      [
        ...data.icons,
        {
          src: document.querySelector<HTMLLinkElement>(
            'link[rel=apple-touch-icon]',
          )!.href,
        },
      ].map(async ({ src }) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      }),
    );
    return { data, icons, type: response.headers.get('content-type') };
  }, href!);
  expect(info.data).toMatchObject({
    name: 'Koxora Studio',
    display: 'standalone',
    scope: '/',
    start_url: '/',
    id: '/',
  });
  expect(info.data.icons[2].purpose).toBe('maskable');
  expect(info.icons).toEqual([
    [192, 192],
    [512, 512],
    [512, 512],
    [180, 180],
  ]);
  expect(info.type).toMatch(/application\/(manifest\+)?json/);
});

interface SaveRecord {
  files: number[][];
  names: string[];
  active: boolean[];
  aborted: number;
  mode: 'cancel' | 'deny' | 'write' | 'ok';
}
type AppWindow = Window & { record: SaveRecord };
test('Save as uses a fresh browser picker, respects cancellation and never downloads on errors', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const downloads: string[] = [];
  page.on('download', (item) => downloads.push(item.suggestedFilename()));
  await page.addInitScript(() => {
    const record: SaveRecord = {
      files: [],
      names: [],
      active: [],
      aborted: 0,
      mode: 'ok',
    };
    Object.assign(window, {
      record,
      showSaveFilePicker: async ({
        suggestedName,
        types,
      }: {
        suggestedName: string;
        types: { accept: Record<string, string[]> }[];
      }) => {
        if (types[0].accept['application/zip'][0] !== '.koxora')
          throw new Error('Invalid type');
        record.names.push(suggestedName);
        record.active.push(navigator.userActivation.isActive);
        if (record.mode === 'cancel')
          throw new DOMException('Cancel', 'AbortError');
        if (record.mode === 'deny')
          throw new DOMException('Denied', 'NotAllowedError');
        let data: number[] = [];
        return {
          createWritable: async () => ({
            async write(bytes: Uint8Array) {
              if (record.mode === 'write') throw new Error('Disk full');
              data = [...bytes];
            },
            async close() {
              record.files.push(data);
            },
            async abort() {
              record.aborted++;
            },
          }),
        };
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const save = page.getByRole('button', { name: 'Save as…', exact: true });
  await page.getByRole('textbox', { name: 'Project name' }).fill('My map Ω');
  await page.keyboard.press('ControlOrMeta+s');
  const read = () =>
    page.evaluate(() => (window as unknown as AppWindow).record);
  await expect.poll(async () => (await read()).files.length).toBe(1);
  const first = await read();
  expect(first.names).toEqual(['My map Ω.koxora']);
  expect(first.active).toEqual([true]);
  expect(
    (await importProject(Uint8Array.from(first.files[0]))).manifest.title,
  ).toBe('My map Ω');
  for (const mode of ['cancel', 'deny', 'write'] as const) {
    await page.evaluate((next) => {
      (window as unknown as AppWindow).record.mode = next;
    }, mode);
    await save.click();
    await expect(save).toBeEnabled();
    if (mode === 'cancel') await expect(page.getByRole('alert')).toHaveCount(0);
    else
      await expect(page.getByRole('alert')).toContainText('Download project');
  }
  await page.getByRole('textbox', { name: 'Project name' }).fill('Retry Ω');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const final = await read();
  expect(final.files).toHaveLength(1);
  expect(final.aborted).toBe(1);
  expect(final.names).toHaveLength(4);
  expect(downloads).toEqual([]);
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page
    .getByRole('menuitem', { name: 'Download project', exact: true })
    .click();
  const copy = await downloaded;
  // WebKit can substitute an underscore for a space in a download name.
  // The actual project title must survive in every browser.
  expect(copy.suggestedFilename()).toMatch(/^Retry[ _]Ω\.koxora$/);
  const reopened = await importProject(
    new Uint8Array(readFileSync((await copy.path())!)),
  );
  expect(reopened.manifest.title).toBe('Retry Ω');
  await page
    .getByRole('button', { name: 'Local projects', exact: false })
    .click();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByRole('alert')).toContainText('Download project');
});
