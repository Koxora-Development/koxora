import type { Page } from '@playwright/test';

export async function activateOfficeMenu(
  page: Page,
  menu: string,
  ...entries: string[]
) {
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: menu, exact: true })
    .press('Enter');
  for (const entry of entries) {
    await page
      .getByRole('menu', { name: menu, exact: true })
      .getByRole('menuitem', { name: entry, exact: true })
      .press('Enter');
    menu = entry;
  }
}
