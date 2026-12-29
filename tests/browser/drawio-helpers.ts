import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import type { Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { crc32, importProject } from '../../packages/project/src/index';

export const packed = (model: string) =>
  deflateRawSync(encodeURIComponent(model)).toString('base64');
export async function open(page: Page) {
  await activateOfficeMenu(page, 'File', 'Import', 'draw.io / diagrams.net…');
  return page.getByRole('dialog', { name: 'Import draw.io / diagrams.net' });
}
export async function load(
  page: Page,
  input: string | Buffer,
  name = 'Campus.drawio',
) {
  await page.getByLabel('Local file', { exact: true }).setInputFiles({
    name,
    buffer: typeof input === 'string' ? Buffer.from(input) : input,
    mimeType: 'application/octet-stream',
  });
}
export async function download(page: Page) {
  const result = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download project', exact: true })
    .click();
  return importProject(readFileSync((await (await result).path())!));
}
export const confirm = (page: Page) =>
  page.getByRole('button', { name: 'Create and open project', exact: true });

export function chunk(type: string, data: Buffer) {
  const header = Buffer.alloc(4),
    tail = Buffer.alloc(4);
  const body = Buffer.concat([Buffer.from(type), data]);
  header.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([header, body, tail]);
}

export async function waitForOffline(page: Page) {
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
