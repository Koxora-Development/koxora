// Run against unpacked, verified release archives. No production writes or
// service worker test hooks. Only the server's document root changes.
import { strict as assert } from 'node:assert';
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, extname, resolve } from 'node:path';
import { once } from 'node:events';
import { chromium, expect } from '@playwright/test';

const [released, legacy] = process.argv.slice(2);
if (!released)
  throw new Error('Provide the unpacked Studio 0.4.0 or 0.3.1 directory');
const built = resolve('apps/studio-web/dist');
const entry = (dir) =>
  readFileSync(join(dir, 'index.html'), 'utf8').match(
    /src="(\/assets\/index-[^"]+\.js)"/,
  )[1];
const releases = new Map([
  ['/assets/index-CAMhCU4D.js', '0.3.1'],
  ['/assets/index-Bl-mtNuH.js', '0.4.0'],
]);
const version = releases.get(entry(released));
assert.ok(version, 'Expected a verified Studio 0.4.0 or 0.3.1 archive');
console.log('Upgrade from', version, entry(released), 'to', entry(built));
assert.notEqual(entry(built), entry(released));
let root;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = join(root, path === '/' ? 'index.html' : path);
  if (
    !statSync(file, { throwIfNoEntry: false })?.isFile() ||
    path.includes('..') ||
    (path !== '/' && path.endsWith('/'))
  )
    return res.writeHead(404).end();
  const mime = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
  };
  res.writeHead(200, {
    'Content-Type': mime[extname(file)] ?? 'text/plain',
    'Cache-Control': path.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  });
  res.end(readFileSync(file));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port + '/';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const title = (page) => page.locator('.office-document-name input');
const loaded = (page) =>
  page.locator('script[type="module"][src]').getAttribute('src');
const timeout = 30000;
async function scenario(mode) {
  root = mode === 'legacy' ? legacy : released;
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    viewport: null,
    locale: 'en-US',
  });
  try {
    let page = context.pages()[0];
    await page.goto(origin);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    assert.equal(await loaded(page), entry(root));
    if (mode === 'installed') {
      const cdp = await context.browser().newBrowserCDPSession();
      await cdp.send('PWA.install', {
        manifestId: origin,
        installUrlOrBundleUrl: origin,
      });
      await cdp.send('PWA.changeAppUserSettings', {
        manifestId: origin,
        displayMode: 'standalone',
      });
      const opened = context.waitForEvent('page');
      await cdp.send('PWA.launch', { manifestId: origin });
      const app = await opened;
      await page.close();
      page = app;
      await page.waitForFunction(
        () => matchMedia('(display-mode: standalone)').matches,
      );
    }
    await button(page, 'New project').click();
    await title(page).fill('Saved before upgrade');
    await title(page).press('Enter');
    await button(page, 'Rectangle').click();
    await page.locator('.interactive-canvas').click();
    await expect(page.locator('[data-node-id]')).toHaveCount(1);
    await expect(page.locator('.save-status')).toHaveText(
      'Saved on this device',
    );
    let other;
    if (mode === 'two-tabs') {
      other = await context.newPage();
      await other.goto(origin);
      await button(other, 'New project').click();
      await expect(other.locator('.save-status')).toHaveText(
        'Saved on this device',
      );
      await title(other).fill('Draft in another tab');
      await page.bringToFront();
    }
    root = built;
    const reopen = async (awaitActivation = false) => {
      const next = await context.newPage();
      const monitor = awaitActivation
        ? await context.newCDPSession(next)
        : null;
      let waiting;
      if (monitor) {
        monitor.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
          for (const version of versions)
            if (version.status === 'installed') waiting = version.versionId;
        });
        await monitor.send('ServiceWorker.enable');
        await expect.poll(() => waiting, { timeout }).toBeTruthy();
      }
      let active = false;
      monitor?.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
        if (
          versions.some(
            (v) => v.versionId === waiting && v.status === 'activated',
          )
        )
          active = true;
      });
      await page.close();
      if (monitor) await expect.poll(() => active, { timeout }).toBe(true);
      page = next;
      await page.goto(origin);
      await button(page, 'New project').waitFor();
    };
    if (mode === 'cold') await reopen();
    else if (mode === 'reload' || mode === 'two-tabs' || mode === 'legacy')
      await page.reload();
    else {
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      await context.setOffline(false);
      await page.waitForFunction(() => navigator.onLine);
    }
    if (mode === 'legacy') {
      // 0.3.0 has no activation UI. Let its last window close, then wait
      // for normal activation before opening the same installed origin.
      await page.waitForFunction(
        async () => !!(await navigator.serviceWorker.ready).waiting,
      );
      await reopen(true);
    }
    if ((await loaded(page)) !== entry(built)) {
      await expect(button(page, 'Reload now')).toBeVisible({ timeout });
      await button(page, 'Later').click();
      await button(page, 'Update available').click();
      const navigation = page.waitForEvent('framenavigated');
      await button(page, 'Reload now').click();
      await navigation;
    }
    await button(page, 'New project').waitFor();
    assert.equal(await loaded(page), entry(built));
    if (mode === 'installed')
      assert(
        await page.evaluate(
          () => matchMedia('(display-mode: standalone)').matches,
        ),
      );
    await page.getByRole('menuitem', { name: 'Help', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Check for updates' }).click();
    await expect(page.locator('.web-update-notice')).toContainText(
      'up to date',
      { timeout },
    );
    await context.setOffline(true);
    if (other) {
      await expect(title(other)).toHaveValue('Draft in another tab');
      assert.equal(await loaded(other), entry(released));
      assert(
        await other.evaluate(
          async (path) => (await fetch(path)).ok,
          entry(released),
        ),
      );
    }
    await page.reload();
    await page
      .locator('.project-card')
      .filter({ hasText: 'Saved before upgrade' })
      .getByRole('button', { name: 'Open project', exact: true })
      .click();
    await expect(page.locator('[data-node-id]')).toHaveCount(1);
    await expect(title(page)).toHaveValue('Saved before upgrade');
    assert.equal(await loaded(page), entry(built));
    console.log(mode, 'passed', entry(built));
  } finally {
    await context.close();
  }
}
try {
  for (const mode of [
    'live',
    'reload',
    'two-tabs',
    'cold',
    'installed',
    ...(legacy ? ['legacy'] : []),
  ])
    await scenario(mode);
} finally {
  server.close();
}
