import { expect, test, type Page } from '@playwright/test';

// Each case provisions the entire offline shell and a second worker.
test.setTimeout(60_000);

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function controlled(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, {
          once: true,
        }),
      );
  });
}

test('a waiting Studio update can be deferred and applied offline in just the consenting tab', async ({
  page,
  context,
}) => {
  // Seed the previous registration before loading Studio. Changing just the
  // URL exercises the real generated Workbox worker without a second build.
  await page.goto('/licenses/tabler-icons.txt');
  await page.evaluate(() =>
    navigator.serviceWorker.register('/sw.js?previous'),
  );
  await controlled(page);
  await page.goto('/');
  const reload = button(page, 'Reload now');
  await expect(reload).toBeInViewport();
  await button(page, 'Later').click();
  await expect(reload).toHaveCount(0);
  expect(
    await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
  ).toContain('?previous');

  const other = await context.newPage();
  await other.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { value: ['de'] });
  });
  await other.goto('/');
  await expect(button(other, 'Jetzt neu laden')).toBeVisible();
  await button(other, 'Neues Projekt').click();
  await expect(other.locator('.save-status')).toHaveText(
    'Auf diesem Gerät gespeichert',
  );
  const title = other.locator('.office-document-name input');
  await title.fill('Draft in another tab');

  await page.bringToFront();
  await context.setOffline(true);
  await button(page, 'Update available').click();
  const navigation = page.waitForEvent('framenavigated');
  await reload.click();
  await navigation;
  await expect(button(page, 'New project')).toBeVisible();
  await expect(reload).toHaveCount(0);
  for (const tab of [page, other])
    await expect
      .poll(() =>
        tab.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
      )
      .toMatch(/\/sw\.js$/);
  await expect(title).toHaveValue('Draft in another tab');
  await expect(button(other, 'Später')).toBeVisible();
});

test('first install is quiet and a live update respects drawing, autosave, dialogs and title drafts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/');
  await controlled(page);
  const reload = button(page, 'Reload now');
  await expect(reload).toHaveCount(0);
  await button(page, 'New project').click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.locator('[data-ribbon-tab="drawing"]').click();
  await button(page, 'Freehand pen').click();
  const canvas = page.locator('.interactive-canvas');
  const draft = canvas.locator('[data-node-id="preview"]');
  // Switching ribbons resizes the canvas. Let ResizeObserver finish before
  // starting the stroke, since a resize cancels an active gesture.
  await canvas.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await canvas.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(draft).toHaveCount(1);
  const assertWaiting = () =>
    expect
      .poll(() =>
        page.evaluate(async () => {
          const { waiting } = await navigator.serviceWorker.ready;
          return {
            active: navigator.serviceWorker.controller?.scriptURL,
            next: waiting?.scriptURL,
            state: waiting?.state,
          };
        }),
      )
      .toEqual({
        active: new URL('/sw.js', page.url()).href,
        next: new URL('/sw.js?next', page.url()).href,
        state: 'installed',
      });
  await page.evaluate(() => navigator.serviceWorker.register('/sw.js?next'));
  await assertWaiting();
  await expect(reload).toBeVisible();
  await button(page, 'Later').click();
  await button(page, 'Update available').click();
  await reload.click();
  await expect(canvas).toBeFocused();
  await expect(draft).toHaveCount(1);
  await expect(page.locator('.web-update-notice')).toContainText(
    'Finish editing',
  );
  await assertWaiting();
  // Hold the autosave delay while checking the dirty state. On a busy
  // runner the first locator poll can otherwise arrive after the write.
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  try {
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Enter');
    await page.clock.runFor(64);
    await expect(draft).toHaveCount(0);
    await expect(
      canvas.locator('[data-node-id]:not([data-node-id="preview"])'),
    ).toHaveCount(1);
    await expect(page.locator('.save-status')).toHaveClass(/pending/);
    await expect(reload).toBeDisabled();
  } finally {
    await page.clock.resume();
  }
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await expect(reload).toBeEnabled();

  await button(page, 'Settings…').click();
  await expect(page.locator('.web-update-notice .primary')).toBeDisabled();
  await page.keyboard.press('Escape');
  const title = page.getByRole('textbox', { name: 'Project name' });
  await title.fill('Uncommitted title');
  await reload.click();
  await expect(title).toHaveValue('Uncommitted title');
  await expect(page.locator('.web-update-notice')).toContainText(
    'Finish editing',
  );
  await assertWaiting();
  await expect(title).toHaveValue('Uncommitted title');
});

test('the desktop shell ignores a waiting browser worker', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI__: {
        core: {
          invoke: async (command: string) => {
            if (command === 'storage_status') return { firstRun: false };
            if (command === 'project_list') return [];
            return null;
          },
        },
      },
    });
  });
  await page.goto('/');
  await controlled(page);
  await page.evaluate(() => navigator.serviceWorker.register('/sw.js?next'));
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await navigator.serviceWorker.ready).waiting?.state,
      ),
    )
    .toBe('installed');
  await expect(button(page, 'New project')).toBeVisible();
  await expect(button(page, 'Reload now')).toHaveCount(0);
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Help', exact: true })
    .click();
  await expect(
    page.getByRole('menuitem', { name: 'License and source code' }),
  ).toBeVisible();
  await expect(page.getByRole('menu').locator('a[href]')).toHaveCount(0);
});

test('Help checks the controlling build and lets a disconnected user retry', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await controlled(page);
  async function check() {
    await page.getByRole('menuitem', { name: 'Help', exact: true }).click();
    await page
      .getByRole('menuitem', { name: 'Check for updates' })
      .press('Enter');
  }
  const notice = page.locator('.web-update-notice');
  await check();
  await expect(notice).toContainText('up to date');
  await button(page, 'Close').click();
  await context.setOffline(true);
  await check();
  await expect(notice).toContainText('Offline');
  await context.setOffline(false);
  await button(page, 'Check for updates').click();
  await expect(notice).toContainText('up to date');
});
