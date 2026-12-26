import { expect, type Page } from '@playwright/test';

export async function activateOfficeMenu(
  page: Page,
  menu: string,
  ...entries: string[]
) {
  const trigger = page
    .getByRole('menubar')
    .getByRole('menuitem', { name: menu, exact: true });
  // The menu is mounted while a project is still opening. Keyboard presses
  // can reach a disabled trigger before the editor is ready.
  await expect(trigger).toBeEnabled();
  await trigger.press('Enter');
  for (const entry of entries) {
    const command = page
      .getByRole('menu', { name: menu, exact: true })
      .getByRole('menuitem', { name: entry, exact: true });
    await expect(command).toBeEnabled();
    await command.press('Enter');
    menu = entry;
  }
}
