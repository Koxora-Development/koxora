import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { campusNetwork } from '../fixtures/network';
import { exportProject } from '../../packages/project/src/index';

test('offline network layout preview can be cancelled or applied with the keyboard and undone once', async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 1400, height: 940 });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora')
    .setInputFiles({
      name: 'Campus.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(campusNetwork())),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  const field = page.getByRole('textbox', { name: 'Page code', exact: true });
  const start = await field.inputValue();
  const open = () => activateOfficeMenu(page, 'Format', 'Arrange network');
  await open();
  const dialog = page.getByRole('dialog', { name: 'Arrange network' });
  await expect(dialog.locator('svg [data-node-id]')).toHaveCount(6);
  await expect(
    dialog.locator('dt').filter({ hasText: 'Cable crossings' }).locator('..'),
  ).toContainText('3 → 0');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('network.png') });
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue(start);
  await open();
  await dialog.getByRole('button', { name: 'Apply changes' }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(field).not.toHaveValue(start);
  await activateOfficeMenu(page, 'File', 'Export', 'Page image…');
  const [svg] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Export image', exact: true })
      .click(),
  ]);
  const xml = readFileSync((await svg.path())!, 'utf8');
  expect(xml).toContain('<svg');
  expect(xml).toContain('West');
  expect(xml).toContain('East');
  await activateOfficeMenu(page, 'File', 'Print…');
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Save as PDF', exact: true })
      .click(),
  ]);
  const bytes = readFileSync((await pdf.path())!);
  expect(bytes.toString('latin1', 0, 5)).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(2000);
  if (process.env.KOXORA_CAPTURE) {
    writeFileSync(info.outputPath('campus.svg'), xml);
    writeFileSync(info.outputPath('campus.pdf'), bytes);
  }
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(field).toHaveValue(start);
});
test('stage network edits, diagnose a shared physical socket, undo and keep the corrected cable after restart', async ({
  page,
  context,
}, info) => {
  const project = campusNetwork(),
    base = project.documents[0].pages[0];
  base.connections[2].sourceId = base.nodes[0].id;
  base.nodes.push({
    ...base.nodes[0],
    id: crypto.randomUUID(),
    kind: 'unknown-device',
    content: {},
  });
  const buffer = Buffer.from(await exportProject(project));
  if (process.env.KOXORA_CAPTURE)
    writeFileSync(info.outputPath('Campus.koxora'), buffer);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page.getByRole('dialog').getByLabel('Import .koxora').setInputFiles({
    name: 'Campus.koxora',
    mimeType: 'application/zip',
    buffer,
  });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  const open = () => activateOfficeMenu(page, 'Format', 'Network properties');
  await open();
  const dialog = page.getByRole('dialog', { name: 'Network properties' });
  const item = dialog.getByRole('combobox', { name: 'Device or cable' });
  const apply = dialog.getByRole('button', { name: 'Apply changes' });
  const add = dialog.getByRole('button', { name: 'Add port' });
  const source = dialog.getByRole('combobox', { name: 'Source port' });
  const name = dialog.getByRole('textbox', { name: 'Port name' });
  await dialog.getByRole('checkbox', { name: 'Pin position' }).check();
  await dialog.getByRole('checkbox', { name: 'Pin position' }).uncheck();
  await expect(apply).toBeDisabled();
  await add.click();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(apply).toBeDisabled();
  await dialog.getByLabel('VLAN', { exact: true }).fill('1e');
  await item.selectOption({ index: 1 });
  await expect(apply).toBeDisabled();
  await item.selectOption({ index: 0 });
  await expect(dialog.getByLabel('VLAN', { exact: true })).toHaveValue('1e');
  await dialog.getByLabel('VLAN', { exact: true }).fill('');
  await expect(apply).toBeDisabled();
  await dialog.getByLabel('IP address / prefix').fill('192.0.2.1/35');
  await expect(apply).toBeDisabled();
  await dialog.getByLabel('IP address / prefix').fill('192.0.2.1/24');
  await dialog.getByLabel('VLAN', { exact: true }).fill('30');
  await add.press('Enter');
  await name.first().fill('WAN');
  await dialog.getByLabel('Medium').selectOption('fiber');
  await dialog.getByLabel('Speed (Mbit/s)').fill('10000');
  await add.click();
  await name.last().fill('LAN 1');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('ports.png') });
  await item.selectOption({ index: 6 });
  await source.selectOption({ label: 'WAN' });
  await item.selectOption({ index: 8 });
  await source.selectOption({ label: 'WAN' });
  await expect(
    dialog.getByText('Multiple cable ends use this physical port'),
  ).toBeVisible();
  await item.selectOption({ index: 0 });
  await expect(
    dialog.getByRole('button', { name: 'Remove' }).first(),
  ).toBeDisabled();
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  await open();
  await item.selectOption({ index: 8 });
  await source.selectOption({ label: 'LAN 1' });
  await expect(dialog.locator('.network-warnings')).toHaveCount(0);
  await apply.click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await open();
  await expect(
    dialog.getByText('Multiple cable ends use this physical port'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await open();
  await item.selectOption({ index: 8 });
  await expect(source.locator('option:checked')).toHaveText('LAN 1');
  await expect(dialog.locator('.network-warnings')).toHaveCount(0);
});
