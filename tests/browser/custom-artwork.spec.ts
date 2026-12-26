import { readFileSync } from 'node:fs';
import { expect, test, type Page } from './download-test';
import { importProject } from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';

test.describe.configure({ timeout: 60_000 });

async function start(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: 'New blank project' })
    .click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
}

async function insert(page: Page, type: string, buffer: Buffer) {
  const svg = type === 'svg+xml';
  const picker = page.waitForEvent('filechooser');
  await activateOfficeMenu(
    page,
    'Insert',
    svg ? 'Custom SVG shape…' : 'Image…',
  );
  await (
    await picker
  ).setFiles({
    name: 'local.' + (svg ? 'svg' : type),
    mimeType: 'image/' + type,
    buffer,
  });
}

test('local PNG, JPEG, WebP and scalable vector shapes survive editing, export and reopening', async ({
  page,
}) => {
  await start(page);
  const canvas = page.locator('.interactive-canvas');
  const pictures = canvas.locator('[data-node-id] > image');
  let count = 0;
  for (const type of ['png', 'jpeg', 'webp']) {
    const source = await page.evaluate((type) => {
      const canvas = document.createElement('canvas');
      canvas.width = 90;
      canvas.height = 60;
      const drawing = canvas.getContext('2d')!;
      drawing.fillStyle = '#00ba90';
      drawing.fillRect(0, 0, 90, 60);
      return canvas.toDataURL('image/' + type);
    }, type);
    // Some WebKit hosts can decode WebP but only encode PNG and JPEG.
    if (!source.startsWith('data:image/' + type)) continue;
    await insert(page, type, Buffer.from(source.split(',')[1], 'base64'));
    await expect(pictures).toHaveCount(++count);
    await expect(pictures.last()).toHaveAttribute(
      'href',
      /^data:image\/png;base64,/,
    );
  }
  expect(count).toBeGreaterThanOrEqual(2);
  const vector = canvas.locator(
    '[data-node-id] > svg[viewBox="0 0 42 22"] > path',
  );
  await insert(
    page,
    'svg+xml',
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 22"><g fill="#e56025" transform="translate(1 1)"><path d="M0 0L40 0L20 20Z"/></g></svg>',
    ),
  );
  await expect(vector).toHaveAttribute('fill', '#e56025');
  await expect(vector).toHaveAttribute('transform', 'matrix(1 0 0 1 1 1)');
  await page.getByRole('button', { name: 'Undo', exact: true }).press('Enter');
  await expect(vector).toHaveCount(0);
  await expect(pictures).toHaveCount(count);
  await page.getByRole('button', { name: 'Redo', exact: true }).press('Enter');
  await expect(vector).toHaveCount(1);

  await activateOfficeMenu(page, 'File', 'Export', 'Page image…');
  const dialog = page.getByRole('dialog', { name: 'Export page image' });
  await dialog
    .getByLabel('File format')
    .selectOption({ label: 'SVG vector image (.svg)' });
  const svgFile = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export image' }).click();
  const exported = readFileSync((await (await svgFile).path())!, 'utf8');
  expect(exported).toContain('href="data:image/png;base64,');
  expect(exported).toContain('fill="#e56025"');
  expect(exported).not.toContain('local.svg');
  // Verify a self-contained export actually paints both layers in image mode,
  // the same path used for PNG, JPEG and print output.
  const colors = await page.evaluate(async (source) => {
    const image = new Image();
    image.src =
      'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
    await image.decode();
    const bitmap = document.createElement('canvas');
    bitmap.width = image.naturalWidth;
    bitmap.height = image.naturalHeight;
    const context = bitmap.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let green = false,
      orange = false;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 30 && data[i + 1] > 170 && data[i + 2] > 120) green = true;
      if (data[i] > 210 && data[i + 1] < 120 && data[i + 2] < 65) orange = true;
    }
    return { green, orange };
  }, exported);
  expect(colors).toEqual({ green: true, orange: true });

  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const download = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download project', exact: true })
    .click();
  const project = await importProject(
    new Uint8Array(readFileSync((await (await download).path())!)),
  );
  expect(project.manifest.requiredFeatures).toContain('local-artwork-v1');
  expect(project.documents[0].pages[0].nodes).toHaveLength(count + 1);
  expect(
    project.assets.every((asset) => asset.mediaType !== 'image/svg+xml'),
  ).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(vector).toHaveCount(1);
  await expect(pictures).toHaveCount(count);
});

test('rejects active SVG, external references, oversized files and spoofed images before insertion', async ({
  page,
}) => {
  await start(page);
  const requests: string[] = [];
  await page.route('https://example.invalid/**', async (route) => {
    requests.push(route.request().url());
    await route.abort();
  });
  const fixtures = [
    '<svg viewBox="0 0 20 20"><script>alert(1)</script></svg>',
    '<svg viewBox="0 0 20 20"><image href="https://example.invalid/track"/></svg>',
    '<svg viewBox="0 0 20 20"><rect onclick="alert(1)" width="5" height="5"/></svg>',
    '<svg viewBox="0 0 20 20"><path d="M1 1L2 2" stroke="url(https://example.invalid/track)"/></svg>',
    '<svg viewBox="0 0 20 20"><path d="M0 0 L1 5 c2"/></svg>',
    '<!DOCTYPE svg [<!ENTITY x SYSTEM "https://example.invalid/track">]><svg>&x;</svg>',
  ];
  const dismiss = async (message: string) => {
    await expect(page.getByRole('alert')).toContainText(message);
    await page.getByRole('button', { name: 'Dismiss notification' }).click();
  };
  for (const input of fixtures) {
    await insert(page, 'svg+xml', Buffer.from(input));
    await dismiss('Choose a simple SVG');
  }
  await insert(page, 'svg+xml', Buffer.alloc(131073));
  await dismiss('Try a smaller file');
  await insert(page, 'png', Buffer.from(fixtures[1]));
  await dismiss('Choose a valid');
  // Plausible JPEG dimensions, but no decodable pixels.
  await insert(
    page,
    'jpeg',
    Buffer.from([255, 216, 255, 192, 0, 8, 8, 0, 2, 0, 2, 0]),
  );
  await dismiss('Choose a valid');
  expect(requests).toEqual([]);
  await expect(page.locator('[data-node-id]')).toHaveCount(0);
});

test('imported SVG ports and saved connector endpoints follow the visible drawing offline', async ({
  page,
  context,
}) => {
  await start(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, {
          once: true,
        }),
      );
  });
  await context.setOffline(true);
  await insert(
    page,
    'svg+xml',
    Buffer.from(
      '<svg viewBox="10 20 100 100"><g transform="translate(10 20)"><ellipse cx="50" cy="50" rx="43" ry="39"/></g></svg>',
    ),
  );
  const canvas = page.locator('.interactive-canvas');
  const oval = canvas.locator('[data-node-id] > svg > ellipse');
  await expect(oval).toHaveCount(1);
  const first = (await oval.boundingBox())!;
  const x = first.x + first.width / 2,
    y = first.y + first.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 215, y, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(async () => (await oval.boundingBox())!.x)
    .toBeLessThan(first.x - 130);
  await insert(
    page,
    'svg+xml',
    Buffer.from(
      '<svg viewBox="0 0 100 100"><path d="M50 10 90 90 10 90Z"/></svg>',
    ),
  );
  await expect(canvas.locator('[data-node-id] > svg > path')).toHaveCount(1);
  await page.locator('[data-ribbon-tab="connections"]').click();
  await page.locator('[data-connection-preset="straight-arrow"]').click();
  const id = await oval.evaluate((el) =>
    el.closest('[data-node-id]')!.getAttribute('data-node-id'),
  );
  const buttons = page.locator('[data-port-node="' + id + '"]');
  await expect(buttons.first()).toBeVisible();
  const bounds = (await oval.boundingBox())!;
  const radii = await buttons.evaluateAll(
    (elements, b) =>
      elements.map((el) => {
        const rect = el.getBoundingClientRect();
        return Math.hypot(
          ((rect.x + rect.width / 2 - b.x) * 2) / b.width - 1,
          ((rect.y + rect.height / 2 - b.y) * 2) / b.height - 1,
        );
      }),
    bounds,
  );
  expect(radii.length).toBeGreaterThan(4);
  for (const r of radii) expect(Math.abs(r - 1)).toBeLessThan(0.04);
  await buttons.nth(1).press('Enter');
  await page
    .locator('[data-port-node]:not([data-port-node="' + id + '"])')
    .first()
    .press('Enter');
  const line = canvas.locator('[data-connection-id] .scene-connection');
  const verify = async () => {
    await expect(line).toHaveCount(1);
    const start = await line.evaluate((el) => {
      const path = el as SVGPathElement;
      const p = path.getPointAtLength(0).matrixTransform(path.getScreenCTM()!);
      const ellipse = document.querySelector(
        '.interactive-canvas [data-node-id] > svg > ellipse',
      ) as SVGEllipseElement;
      const local = p.matrixTransform(ellipse.getScreenCTM()!.inverse());
      return Math.hypot((local.x - 50) / 43, (local.y - 50) / 39);
    });
    expect(start).toBeCloseTo(1, 2);
  };
  await verify();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await verify();
});
