import { test, expect, type Page, type Locator } from '@playwright/test';
import { activateOfficeMenu } from './office-menu-path';

test.setTimeout(60_000);
const button = (root: Page | Locator, name: string) =>
  root.getByRole('button', { name, exact: true });
const tab = (page: Page, name: string) =>
  page.getByRole('tab', { name, exact: true });
const chat = (page: Page) => page.locator('.source-chat');
interface ChatFixture {
  records: Map<string, string>;
  requests: Record<string, unknown>[];
  response: string;
  listUnavailable?: boolean;
}
declare global {
  interface Window {
    chatFixture: ChatFixture;
  }
}
async function desktop(page: Page, damaged = false, home = false) {
  await page.addInitScript((corrupt) => {
    const records = new Map<string, string>();
    let settings: {
      active: string | null;
      profiles: Record<string, string>[];
    } = { active: null, profiles: [] };
    window.chatFixture = { records, requests: [], response: 'OK' };
    Object.assign(window, {
      __TAURI__: {
        core: {
          invoke: async (
            command: string,
            args: Record<string, unknown> = {},
          ) => {
            if (command === 'storage_status')
              return { directory: '/test/projects-v1', firstRun: false };
            if (command === 'project_open_next') return null;
            if (command === 'appimage_integration') return { available: false };
            if (command === 'project_list') {
              if (window.chatFixture.listUnavailable) throw 'storage';
              return [...records.keys()];
            }
            if (command === 'project_read')
              return records.get(args.id as string) ?? null;
            if (command === 'project_write') {
              const id = args.id as string;
              if ((records.get(id) ?? null) !== args.expected) throw 'conflict';
              records.set(id, args.value as string);
              return;
            }
            if (command === 'ai_settings') {
              const change = args.change as {
                action: string;
                profile: Record<string, string>;
              } | null;
              if (corrupt && change?.action !== 'disable') throw 'settings';
              if (change?.action === 'activate')
                settings = {
                  active: change.profile.provider,
                  profiles: [change.profile],
                };
              if (change?.action === 'disable') {
                corrupt = false;
                settings = { ...settings, active: null };
              }
              if (change?.action === 'forget')
                settings = { active: null, profiles: [] };
              return settings;
            }
            if (command === 'ai_chat') {
              window.chatFixture.requests.push(
                structuredClone(args.request as Record<string, unknown>),
              );
              return window.chatFixture.response;
            }
            throw new Error(command);
          },
        },
      },
    });
  }, damaged);
  await page.goto('/');
  if (home) return;
  await button(page, 'New project').click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
}
async function settings(page: Page) {
  await page.keyboard.press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings…', exact: true });
  await button(dialog, 'AI').click();
  return dialog;
}
async function enable(page: Page) {
  const dialog = await settings(page);
  await expect(dialog.locator('.ai-state')).toHaveText('AI is off');
  await dialog.getByLabel('Model ID').fill('local-test');
  await button(dialog, 'Save and enable').click();
  await expect(dialog.locator('.ai-state')).toContainText('local-test');
  await button(dialog, 'Close').click();
  await activateOfficeMenu(page, 'View', 'Editor');
  await tab(page, 'AI chat').click();
}
async function send(page: Page, response: string) {
  await page.evaluate((response) => {
    window.chatFixture.response = response;
  }, response);
  await chat(page).getByLabel('Your message').fill('Check layout');
  await button(chat(page), 'Send to Ollama').click();
  await expect(chat(page).getByLabel('Your message')).toHaveValue('');
}
async function attach(page: Page, index = 1) {
  const picker = chat(page).locator('.ai-picker');
  await picker.locator('summary').click();
  await picker.locator('select').selectOption({ index });
  const project = picker.locator('.ai-project').last();
  await project.locator('input').first().check();
}
const actions = (...actions: Record<string, string | number>[]) =>
  JSON.stringify({ actions });
test('consent is per request, proposals never run automatically, and a profile change clears the session', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  await tab(page, 'Editor').click();
  const source = page.getByRole('textbox', { name: 'Diagram source' });
  await source.fill('flowchart LR\nA --> B');
  await tab(page, 'AI chat').click();
  await send(page, 'OK');
  const get = () => page.evaluate(() => window.chatFixture.requests);
  expect(await get()).toEqual([
    expect.objectContaining({ source: null, workspace: null, history: [] }),
  ]);
  await chat(page).getByLabel('Include the current diagram text').check();
  await chat(page).getByLabel('Include the messages shown above').check();
  await send(page, 'flowchart LR\nA[Draft] --> B[Final]');
  expect((await get())[1]).toMatchObject({
    source: 'flowchart LR\nA --> B',
    history: [{ prompt: 'Check layout', answer: 'OK' }],
  });
  await expect(
    chat(page).getByLabel('Include the current diagram text'),
  ).not.toBeChecked();
  await button(chat(page), 'Review in editor').click();
  await expect(source).toHaveValue('flowchart LR\nA[Draft] --> B[Final]');
  await expect(page.locator('.source-projection')).toContainText('Final');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    0,
  );
  await tab(page, 'AI chat').click();
  await chat(page).getByLabel('Include the current diagram text').check();
  await chat(page).getByLabel('Your message').fill('Private draft');
  const dialog = await settings(page);
  await button(dialog, 'Save and enable').click();
  await button(dialog, 'Close').click();
  await expect(chat(page).locator('.ai-turn')).toHaveCount(0);
  await expect(chat(page).getByLabel('Your message')).toHaveValue('');
  await expect(
    chat(page).getByLabel('Include the current diagram text'),
  ).not.toBeChecked();
  await settings(page);
  await button(dialog, 'Turn off AI').click();
  await button(dialog, 'Close').click();
  await expect(tab(page, 'AI chat')).toBeDisabled();
  await expect(source).toHaveValue('flowchart LR\nA[Draft] --> B[Final]');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    'Check layout',
  );
});
test('the active workbook requires approval, supports undo and rejects out-of-scope requests', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  await attach(page);
  await tab(page, 'Editor').click();
  await tab(page, 'AI chat').click();
  const choice = chat(page).locator('.ai-picker .ai-project input').first();
  await expect(choice).toBeChecked();
  await choice.uncheck();
  await expect(chat(page).locator('.ai-share')).toHaveCount(0);
  await choice.check();
  await send(
    page,
    actions({
      op: 'shape',
      kind: 'rectangle',
      page: 'p1',
      id: 's1',
      text: 'Approved',
      x: 0,
      y: 0,
    }),
  );
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    0,
  );
  await button(chat(page), 'Apply to this project').click();
  await expect(chat(page)).toContainText('Changes applied');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    1,
  );
  await activateOfficeMenu(page, 'Edit', 'Undo');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    0,
  );
  await send(
    page,
    actions({ op: 'renamePage', page: 'p1', title: 'Unapproved' }),
  );
  await expect(chat(page).getByRole('alert').last()).toContainText(
    'Nothing was changed',
  );
  await send(page, actions({ op: 'tool', name: 'accounts' }));
  await expect(chat(page).getByRole('alert').last()).toContainText(
    'Nothing was changed',
  );
  await send(page, actions({ op: 'tool', name: 'workspace' }));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await chat(page).locator('.ai-turn').last().getByRole('button').click();
  await expect(page.locator('#layout-pages')).toBeVisible();
});
test('a single turn may span projects but approved copies never replace the originals', async ({
  page,
}) => {
  await desktop(page);
  await activateOfficeMenu(page, 'File', 'New project');
  await expect
    .poll(() => page.evaluate(() => window.chatFixture.records.size))
    .toBe(2);
  await enable(page);
  await attach(page);
  const root = chat(page);
  await root.locator('.ai-picker select').selectOption({ index: 1 });
  await root.locator('.ai-project').last().locator('input').first().check();
  const before = await page.evaluate(() => [...window.chatFixture.records]);
  await send(
    page,
    actions(
      { op: 'newDocument', page: 'p1', title: 'Overview' },
      { op: 'newPage', page: 'p2', title: 'Summary' },
    ),
  );
  const data = await page.evaluate(
    () => window.chatFixture.requests[0].workspace as string,
  );
  expect(JSON.parse(data).pages).toHaveLength(2);
  for (const [id] of before) expect(data).not.toContain(id);
  await expect(root.locator('.ai-review')).toHaveCount(2);
  for (const review of await root.locator('.ai-review').all()) {
    await button(review, 'Save as a new project copy').click();
    await expect(review).toContainText('Project copy saved locally.');
  }
  const after = await page.evaluate(() => [...window.chatFixture.records]);
  expect(after).toHaveLength(4);
  expect(after.slice(0, 2)).toEqual(before);
  await root.getByLabel('Include the messages shown above').check();
  await send(page, 'Done');
  const request = await page.evaluate(() => window.chatFixture.requests[1]);
  expect(request.workspace).toBeNull();
  expect(Object.keys((request.history as object[])[0])).toEqual([
    'prompt',
    'answer',
  ]);
});
test('damaged profile metadata can be reset and a key can be removed without a saved profile', async ({
  page,
}) => {
  await desktop(page, true);
  const dialog = await settings(page);
  await expect(dialog.getByRole('alert')).toContainText(
    'AI profiles cannot be read',
  );
  await button(dialog, 'Turn off AI').click();
  await dialog
    .getByRole('combobox', { name: 'Provider', exact: true })
    .selectOption('openai');
  await button(dialog, 'Remove profile…').click();
  await button(dialog, 'Delete profile and saved key').click();
  await expect(dialog.locator('.ai-state')).toHaveText('AI is off');
});
const proposal = JSON.stringify({
  actions: [
    {
      op: 'createProject',
      title: 'Release',
      documents: [
        {
          title: 'Plans',
          pages: [
            {
              title: 'Steps',
              format: 'mmd',
              text: 'flowchart LR\nA[Plan] --> B[Build]',
            },
            { title: 'Goals', format: 'md', text: '# Goals\n## Launch' },
          ],
        },
        {
          title: 'Infrastructure',
          pages: [
            {
              title: 'Graph',
              format: 'dot',
              text: 'digraph G { web -> store; }',
            },
          ],
        },
      ],
    },
  ],
});
test('the library and workbook share one docked chat with no project creation menu or dialog', async ({
  page,
}) => {
  await desktop(page, false, true);
  await expect(button(page, 'New project with AI')).toHaveCount(0);
  const dialog = await settings(page);
  await dialog.getByLabel('Model ID').fill('local-test');
  await button(dialog, 'Save and enable').click();
  await expect(dialog.locator('.ai-state')).toContainText('local-test');
  await button(dialog, 'Close').click();
  const saved = () => page.evaluate(() => window.chatFixture.records.size);
  await expect(button(page, 'New project with AI')).toHaveCount(0);
  await button(page, 'AI chat').click();
  await send(page, proposal);
  expect(await saved()).toBe(0);
  const home = chat(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(tab(page, 'AI chat')).toHaveAttribute('aria-selected', 'true');
  await expect(home).toContainText('Steps, Goals');
  await expect(home).toContainText('Infrastructure');
  await expect(home).toContainText('Graph');
  await expect(home.getByRole('combobox')).toHaveCount(0);
  await button(home, 'Cancel').click();
  await home.getByLabel('Your message').fill('Still writing');
  await button(page, 'AI chat').click();
  await expect(home).toHaveCount(0);
  expect(await saved()).toBe(0);
  await button(page, 'AI chat').click();
  await expect(home.getByLabel('Your message')).toHaveValue('Still writing');
  await send(page, proposal.replace('digraph G { web -> store; }', '<script>'));
  await expect(home.getByRole('alert')).toContainText('Nothing was changed');
  await expect(button(home, 'Create and open project')).toHaveCount(0);
  await send(page, proposal);
  expect(await saved()).toBe(0);
  expect(
    await page.evaluate(() => window.chatFixture.requests[2]),
  ).toMatchObject({
    workspace: null,
    source: null,
    history: [],
  });
  await send(page, 'A follow-up answer.');
  await home.getByLabel('Include the messages shown above').check();
  await send(page, 'Second follow-up.');
  const history = await page.evaluate(
    () => window.chatFixture.requests.at(-1)?.history as { answer: string }[],
  );
  expect(history.map((item) => item.answer)).toEqual([
    proposal,
    proposal.replace('digraph G { web -> store; }', '<script>'),
    proposal,
    'A follow-up answer.',
  ]);
  await button(home, 'Create and open project').click();
  await expect(tab(page, 'AI chat')).toHaveAttribute('aria-selected', 'true');
  await expect(chat(page)).toContainText('A follow-up answer.');
  await expect(chat(page)).toContainText('Saved on this device');
  await expect(button(chat(page), 'Create and open project')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(saved).toBe(1);
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  await expect(page.locator('.canvas-stage')).not.toHaveAttribute('inert', '');
  await expect(page.locator('.source-projection')).toBeEmpty();
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    2,
  );
  await activateOfficeMenu(page, 'View', 'Editor');
  await expect(
    page.getByRole('textbox', { name: 'Diagram source' }),
  ).toHaveValue('flowchart LR\nA[Plan] --> B[Build]');
});
test('the side chat creates a separate project after checking that the current one is safe', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const before = await page.evaluate(() => [...window.chatFixture.records]);
  await send(page, proposal);
  await button(chat(page), 'Create and open project').click();
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    2,
  );
  await expect(tab(page, 'AI chat')).toHaveAttribute('aria-selected', 'true');
  await expect(chat(page)).toContainText('Saved on this device');
  await send(page, 'OK');
  expect(
    await page.evaluate(() => window.chatFixture.requests.at(-1)),
  ).toMatchObject({
    source: null,
    workspace: null,
    history: [],
  });
  const after = await page.evaluate(() => [...window.chatFixture.records]);
  expect(after).toHaveLength(2);
  expect(after[0]).toEqual(before[0]);
  await button(page, 'Hide properties').click();
  await tab(page, 'Goals').click();
  await expect(chat(page)).toHaveCount(0);
  await tab(page, 'Steps').click();
  await expect(chat(page)).toHaveCount(0);
});

test('the chat and unsent message follow navigation while consent and commands stay on their original page', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  await send(page, proposal);
  await button(chat(page), 'Create and open project').click();
  await expect(chat(page)).toContainText('Saved on this device');
  await send(page, 'flowchart LR\nA --> B');
  await expect(button(chat(page), 'Review in editor')).toBeVisible();
  await attach(page);
  const prompt = chat(page).getByLabel('Your message');
  const attachText = chat(page).getByLabel('Include the current diagram text');
  const includeHistory = chat(page).getByLabel(
    'Include the messages shown above',
  );
  await attachText.check();
  await includeHistory.check();
  await prompt.fill('Compare the two documents');
  await tab(page, 'Goals').click();
  await expect(tab(page, 'AI chat')).toHaveAttribute('aria-selected', 'true');
  await expect(prompt).toHaveValue('Compare the two documents');
  await expect(button(chat(page), 'Review in editor')).toHaveCount(0);
  await expect(attachText).not.toBeChecked();
  await expect(includeHistory).not.toBeChecked();
  await expect(chat(page).locator('.ai-project')).toHaveCount(0);
  await page
    .locator('.sheet-document')
    .selectOption({ label: 'Infrastructure' });
  await expect(tab(page, 'Graph')).toHaveAttribute('aria-selected', 'true');
  await expect(prompt).toHaveValue('Compare the two documents');
  await expect(chat(page)).toContainText('Saved on this device');
  await expect(page.locator('.source-projection')).toBeEmpty();
  await button(chat(page), 'Send to Ollama').click();
  await expect(prompt).toHaveValue('');
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests).toHaveLength(3);
  expect(requests[2]).toMatchObject({
    prompt: 'Compare the two documents',
    workspace: null,
    source: null,
    history: [],
  });
});

test('docking the library chat keeps the search, draft and full set of selected pages visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await desktop(page);
  await enable(page);
  await chat(page).getByLabel('Your message').fill('Library draft');
  await page.locator('.nav-item').first().click();
  const search = page.getByLabel('Search local projects');
  await search.fill('Untitled');
  await expect(button(page, 'AI chat')).toHaveAttribute('aria-pressed', 'true');
  await expect(chat(page).getByLabel('Your message')).toHaveValue(
    'Library draft',
  );
  await button(chat(page), 'Clear chat').click();
  await expect(chat(page).getByLabel('Your message')).toHaveValue('');
  await expect(search).toHaveValue('Untitled');
  await attach(page);
  const input = chat(page).getByLabel('Your message');
  await input.fill('My question');
  const label = tab(page, 'AI chat');
  const box = (await label.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 35, y + 18, { steps: 10 });
  const target = page.locator('.dock-targets > [data-edge=left]');
  await expect(target).toBeVisible();
  const drop = (await target.boundingBox())!;
  await page.mouse.move(drop.x + drop.width / 2, drop.y + drop.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
  await expect(page.locator('[data-dock=left] [role=tab]')).toHaveText(
    'AI chat',
  );
  await expect(input).toHaveValue('My question');
  const checked = chat(page).locator('.ai-picker .ai-project input').first();
  await expect(checked).toBeVisible();
  await expect(checked).toBeChecked();
  await checked.uncheck();
  await send(page, 'OK');
  expect(
    await page.evaluate(() => window.chatFixture.requests.at(-1)?.workspace),
  ).toBeNull();
  await input.fill('Reopen with this draft');
  await button(page, 'Open project').click();
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  await expect(input).toHaveValue('Reopen with this draft');
  await expect(tab(page, 'AI chat')).toHaveAttribute('aria-selected', 'true');
  await button(chat(page), 'Clear chat').click();
  await expect(input).toHaveValue('');
  await expect(chat(page).locator('.ai-turn')).toHaveCount(0);
  await tab(page, 'Properties').click();
  await input.fill('Still on the left');
  await page.locator('.nav-item').first().click();
  await expect(input).toHaveValue('Still on the left');
  await button(page, 'Open project').click();
  await page.locator('[data-dock=left] .office-close').click();
  await expect(chat(page)).toHaveCount(0);
  await page.setViewportSize({ width: 750, height: 640 });
  await expect(page.locator('.office-properties')).toHaveCount(0);
});
test('a project saved before a list failure cannot be submitted twice', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  await send(page, proposal);
  await page.evaluate(() => {
    window.chatFixture.listUnavailable = true;
  });
  await button(chat(page), 'Create and open project').click();
  await expect(chat(page)).toContainText('Saved on this device');
  await expect(button(chat(page), 'Create and open project')).toHaveCount(0);
  expect(await page.evaluate(() => window.chatFixture.records.size)).toBe(2);
});
