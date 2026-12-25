import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { exportProject } from '../../packages/project/src/index';
import { createFromTemplate } from '../fixtures/official-templates';
import { activateOfficeMenu } from './office-menu-path';

export type Messages = Record<string, string>;
const english: Messages = JSON.parse(
  readFileSync('packages/i18n/src/locales/en.json', 'utf8'),
);
export function marketButton(page: Page, name: string) {
  return page
    .locator('.market-browser')
    .getByRole('button', { name, exact: true });
}
export async function expectAllInstalled(page: Page) {
  await expect(marketButton(page, 'Discover')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.market-empty [role=status]')).toHaveText(
    'All matching items are already installed.',
  );
  await expect(page.locator('.market-tile')).toHaveCount(0);
}
export async function expectEmptyLibrary(page: Page) {
  await expect(marketButton(page, 'Installed')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.market-empty [role=status]')).toHaveText(
    'No installed items match this filter.',
  );
  await expect(page.locator('.market-tile')).toHaveCount(0);
}
export async function gallery(page: Page, m: Messages = english) {
  await page.route('https://koxora.app/marketplace/**', (r) => r.abort());
  await activateOfficeMenu(page, m['office.menu.file'], m['marketplace.title']);
  const installed = marketButton(page, m['marketplace.library']);
  await installed.click();
  await expect(installed).toHaveAttribute('aria-pressed', 'true');
}
export async function returnToProjects(page: Page, m: Messages = english) {
  const sidebar = page.getByRole('complementary', {
    name: m['office.navigation'],
    exact: true,
  });
  if (!(await sidebar.isVisible()))
    await page
      .locator('.office-quickbar')
      .getByRole('button', { name: m['office.navigation'], exact: true })
      .click();
  await sidebar.getByRole('button', { name: m['project.recent'] }).click();
  await expect(
    page.getByRole('heading', {
      name: m['start.library'],
      exact: true,
      level: 1,
    }),
  ).toBeFocused();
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
  await expect(marketButton(page, m['marketplace.projects'])).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    page
      .locator('.template-local')
      .getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
}
export function useTemplateButton(
  page: Page,
  id: string,
  m: Messages = english,
) {
  const title = m[`templates.${id}.title`];
  return page.locator('.template-card.market-tile').getByRole('button', {
    name: m['templates.useNamed'].replace('{title}', title),
    exact: true,
  });
}
export async function useLocal(page: Page, id: string, m: Messages = english) {
  await useTemplateButton(page, id, m).click();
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
