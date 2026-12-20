import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { exportProject } from '../../packages/project/src/index';
import { createFromTemplate } from '../fixtures/official-templates';
import { activateOfficeMenu } from './office-menu-path';

export type Messages = Record<string, string>;
const english: Messages = JSON.parse(
  readFileSync('packages/i18n/src/locales/en.json', 'utf8'),
);
export async function gallery(page: Page, m: Messages = english) {
  await page.route('https://koxora.app/marketplace/**', (r) => r.abort());
  await activateOfficeMenu(page, m['office.menu.file'], m['marketplace.title']);
  await page
    .getByRole('button', { name: m['templates.category.local'], exact: true })
    .click();
  await expect(page.locator('.market-library')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
}
export async function addFixture(
  page: Page,
  id: string,
  m: Messages = english,
) {
  const title = m[`templates.${id}.title`];
  const p = createFromTemplate(
    id,
    title,
    (k) => m[k],
    () => crypto.randomUUID(),
    '2026-03-26T14:00:00.000Z',
  );
  const input = page.locator('.market-browser input[type=file]');
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: id + '.template.koxora',
    mimeType: 'application/zip',
    buffer: Buffer.from(await exportProject(p)),
  });
  const dialog = page.getByRole('dialog', { name: m['marketplace.import'] });
  await expect(dialog).toContainText(title);
  await dialog.getByRole('button', { name: m['marketplace.save'] }).click();
  await expect(
    page.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
}
export async function useLocal(page: Page, id: string, m: Messages = english) {
  await page
    .locator('.template-card')
    .filter({
      has: page.getByRole('heading', {
        name: m[`templates.${id}.title`],
        exact: true,
      }),
    })
    .getByRole('button')
    .first()
    .click();
}
export async function startFixture(
  page: Page,
  id: string,
  m: Messages = english,
) {
  await gallery(page, m);
  await addFixture(page, id, m);
  await useLocal(page, id, m);
}
