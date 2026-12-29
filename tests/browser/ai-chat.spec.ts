import { test, expect, type Page, type Locator } from '@playwright/test';
import {
  parseProject,
  serializeProject,
} from '../../packages/project/src/index';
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
  replies?: string[];
  reportedModel?: string;
  nativeCall?: boolean;
  streams: ((delta: string) => void)[];
  interruption?: 'truncated' | 'reasoningLimit' | 'contextLimit' | 'incomplete';
  failures?: { code: string; status: number | null; message: string | null }[];
  networkError?: boolean;
  lookups: string[];
  probes: string[];
  probeReasoningOff?: boolean;
  pause?: boolean;
  waitForWrite?: boolean;
  waitForRead?: boolean;
  timings?: number[];
  paused: { command: string; requestId: unknown; release: () => void }[];
  cancellations: Record<string, unknown>[];
  refuse?: boolean;
  listUnavailable?: boolean;
  smallWindow?: number;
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
      recovered?: string[];
      profiles: Record<string, string>[];
    } = { active: null, profiles: [] };
    window.chatFixture = {
      records,
      requests: [],
      response: 'OK',
      streams: [],
      lookups: [],
      probes: [],
      paused: [],
      cancellations: [],
    };
    Object.assign(window, {
      __TAURI__: {
        core: {
          Channel: class {
            constructor(public onmessage: (delta: string) => void) {}
          },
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
            if (command === 'project_read' || command === 'project_write') {
              const flag =
                command === 'project_read' ? 'waitForRead' : 'waitForWrite';
              if (window.chatFixture[flag]) {
                window.chatFixture[flag] = false;
                await new Promise<void>((release) =>
                  window.chatFixture.paused.push({
                    command,
                    requestId: null,
                    release,
                  }),
                );
              }
              const id = args.id as string;
              if (command === 'project_read') return records.get(id) ?? null;
              if ((records.get(id) ?? null) !== args.expected) throw 'conflict';
              records.set(id, args.value as string);
              return;
            }
            const fixture = window.chatFixture;
            if (command === 'ai_cancel') {
              // Keep the original invocation pending to simulate a late reply.
              fixture.cancellations.push(args);
              return;
            }
            if (command === 'ai_chat') {
              fixture.streams.push(
                (args.progress as { onmessage: (delta: string) => void })
                  .onmessage,
              );
              fixture.requests.push(
                structuredClone(args.request as Record<string, unknown>),
              );
            }
            if (
              fixture.pause &&
              ['ai_chat', 'ai_test', 'ai_models'].includes(command)
            )
              await new Promise<void>((release) => {
                fixture.paused.push({
                  command,
                  requestId: args.requestId,
                  release,
                });
              });
            if (command === 'ai_test') {
              if (args.origin === 'https://openrouter.ai/api/v1' && !args.key)
                throw 'keyRequired';
              window.chatFixture.probes.push(String(args.model));
              window.chatFixture.probeReasoningOff = Boolean(args.reasoningOff);
              if (window.chatFixture.refuse) throw 'auth';
              return null;
            }
            if (command === 'ai_models') {
              window.chatFixture.lookups.push(String(args.provider));
              if (
                args.provider === 'compatible' &&
                args.origin === 'https://openrouter.ai/api/v1/models'
              )
                throw 'invalidServer';
              if (
                args.provider === 'compatible' &&
                args.origin === 'https://openrouter.ai/api/v1'
              )
                return [
                  {
                    id: 'example/large:free',
                    contextWindow: 1048576,
                    features: { tools: true, reasoning: false, images: false },
                  },
                ];
              return [
                {
                  id: 'example:small',
                  contextWindow: window.chatFixture.smallWindow ?? 7245,
                },
                { id: 'example:large', contextWindow: 32000 },
              ];
            }
            if (command === 'ai_filter_models') {
              const patterns = args.patterns as string[];
              if (patterns.includes('[')) throw 'invalid';
              if (patterns.join('/') !== '^example:large$/^unused$')
                throw 'invalid';
              return ['example:large'];
            }
            if (command === 'ai_settings') {
              const change = args.change as {
                action: string;
                model: string;
                provider: string;
                profile: Record<string, string>;
              } | null;
              if (corrupt && change?.action !== 'disable') throw 'settings';
              if (change?.action === 'select') {
                if (window.chatFixture.refuse) throw 'disabled';
                settings.active = change.profile.provider;
                settings.profiles = settings.profiles.map((p) =>
                  p.provider === settings.active
                    ? { ...p, model: change.model }
                    : p,
                );
              }
              if (change?.action === 'activate')
                settings = {
                  active: change.profile.provider,
                  profiles: [
                    ...settings.profiles.filter(
                      (item) => item.provider !== change.profile.provider,
                    ),
                    change.profile,
                  ],
                };
              if (change?.action === 'disable') {
                settings = {
                  ...settings,
                  active: null,
                  recovered: corrupt
                    ? ['openai', 'ollama', 'anthropic', 'compatible']
                    : settings.recovered,
                };
                corrupt = false;
              }
              if (change?.action === 'forget')
                settings = {
                  active:
                    settings.active === change.provider
                      ? null
                      : settings.active,
                  profiles: settings.profiles.filter(
                    (item) => item.provider !== change.provider,
                  ),
                };
              return settings;
            }
            if (command === 'ai_chat') {
              const failure = window.chatFixture.failures?.shift();
              if (failure) throw failure;
              if (window.chatFixture.networkError) throw 'network';
              const text = fixture.replies?.shift() ?? fixture.response;
              if (fixture.timings) {
                const start = performance.now();
                await new Promise((resolve) => setTimeout(resolve, 12));
                fixture.streams.at(-1)?.(text.slice(0, 8));
                fixture.timings.push(performance.now() - start);
                await new Promise((resolve) => setTimeout(resolve, 4));
              }
              return {
                text,
                model: window.chatFixture.reportedModel,
                nativeCall: window.chatFixture.nativeCall,
                interruption: window.chatFixture.interruption,
                usage: { input: 400, output: 112, reasoning: 20 },
                summary: window.chatFixture.pause
                  ? 'Short public summary'
                  : null,
              };
            }
            throw new Error(command);
          },
        },
      },
    });
  }, damaged);
  await page.goto('/');
  if (home) {
    // WebKit can finish navigation before Studio mounts its shortcut listener.
    // Wait for the library to accept input without creating a project.
    await expect(button(page, 'New blank project')).toBeEnabled();
    return;
  }
  await button(page, 'New project').click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
}
async function settings(page: Page) {
  await page.keyboard.press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings…', exact: true });
  await button(dialog, 'AI').click();
  return dialog;
}
async function openChat(page: Page) {
  const chatTab = page
    .locator('.inspector-tabs')
    .getByRole('tab', { name: 'AI chat', exact: true });
  if (!(await chatTab.isVisible()))
    await button(page.locator('.office-quickbar'), 'Inspector').click();
  await chatTab.click();
}
async function enable(page: Page, open = true) {
  const dialog = await settings(page);
  await expect(dialog.locator('.ai-state')).toHaveText('AI is off');
  await dialog.getByLabel('Model ID', { exact: true }).fill('local-test');
  await button(dialog, 'Save and enable').click();
  await expect(dialog.locator('.ai-state')).toContainText('local-test');
  await button(dialog, 'Close').click();
  if (open) await openChat(page);
}
async function send(page: Page, response: string, prompt = 'Check layout') {
  await page.evaluate((response) => {
    window.chatFixture.response = response;
  }, response);
  await chat(page).getByLabel('Your message').fill(prompt);
  await button(chat(page), 'Send to Ollama').click();
  await expect(chat(page).getByLabel('Your message')).toHaveValue('');
  await expect(chat(page).locator('time')).toHaveCount(0);
}
async function attach(page: Page, index = 1) {
  const picker = chat(page).locator('.ai-picker');
  await chat(page).locator('.ai-add').click();
  await picker.locator('select').selectOption({ index });
  const project = picker.locator('.ai-project').last();
  await project.locator('input').first().check();
}
const actions = (...actions: Record<string, unknown>[]) =>
  JSON.stringify({ actions });
function xmlActions(...actions: Record<string, unknown>[]) {
  return actions
    .map(({ op, ...fields }) => {
      const parameters = Object.entries({ action: op, ...fields }).map(
        ([key, value]) =>
          `<parameter=${key}>${typeof value === 'string' ? value : JSON.stringify(value)}</parameter>`,
      );
      return `<tool_call><function=tool>${parameters.join('')}</function></tool_call>`;
    })
    .join('');
}

test('the inspector restores chat and removes its tab and layout setting while AI is off', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await desktop(page);
  const inspector = button(page.locator('.office-quickbar'), 'Inspector');
  const tabs = page.locator('.inspector-tabs [role=tab]');
  const input = chat(page).getByLabel('Your message');
  await expect(tabs).toHaveText(['Properties', 'Editor']);
  await enable(page);
  await input.fill('Private draft');
  await inspector.click();
  await expect(tabs).toHaveCount(0);
  await inspector.click();
  await expect(tab(page, 'AI chat')).toHaveAttribute('aria-selected', 'true');
  await expect(input).toHaveValue('Private draft');

  const dialog = await settings(page);
  const position = dialog.locator('#layout-chat');
  await button(dialog, 'Workspace').click();
  await position.selectOption('left');
  await button(dialog, 'Close').click();
  await tab(page, 'Editor').click();
  const left = page.locator(
    '[data-dock=left] .inspector-tabs [aria-selected=true]',
  );
  const right = page.locator(
    '[data-dock=right] .inspector-tabs [aria-selected=true]',
  );
  await inspector.click();
  await expect(tabs).toHaveCount(0);
  await inspector.click();
  await expect(left).toHaveText('AI chat');
  await expect(right).toHaveText('Editor');
  await expect(input).toHaveValue('Private draft');

  await settings(page);
  await button(dialog, 'Turn off AI').click();
  await button(dialog, 'Workspace').click();
  await expect(dialog.locator('#layout-editor')).toBeVisible();
  await expect(position).toHaveCount(0);
  await button(dialog, 'Close').click();
  await expect(tabs).toHaveText(['Properties', 'Editor']);
  await expect(right).toHaveText('Editor');
  await expect(chat(page)).toHaveCount(0);

  await settings(page);
  await button(dialog, 'Save and enable').click();
  await button(dialog, 'Workspace').click();
  await expect(position).toHaveValue('left');
  await button(dialog, 'Close').click();
  await expect(left).toHaveText('AI chat');
  await expect(right).toHaveText('Editor');
  await expect(input).toHaveValue('');
  expect(await page.evaluate(() => window.chatFixture.requests)).toEqual([]);
});
test('chat keeps zoom beside the canvas or the draft and respects the workspace position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await desktop(page);
  await enable(page);
  const navigation = page.locator('.canvas-navigation:visible');
  await expect(navigation).toHaveCount(1);
  const below = (target: Locator) =>
    target.evaluate(
      (element) =>
        element.getBoundingClientRect().bottom <=
        document
          .querySelector('.canvas-navigation:not([hidden])')!
          .getBoundingClientRect().top +
          1,
    );
  const canvas = page.locator('.interactive-canvas');
  expect(await below(canvas)).toBe(true);
  await expect(canvas).toHaveAttribute('data-camera', /zoom/);
  const camera = await canvas.getAttribute('data-camera');
  await tab(page, 'Editor').click();
  await page.locator('.source-toolbar select').selectOption('mmd');
  const source = page.getByRole('textbox', { name: 'Diagram source' });
  const draft = 'flowchart LR\nA --> B';
  await page.locator('.source-editor input[type=file]').setInputFiles({
    name: 'review.mmd',
    mimeType: 'text/plain',
    buffer: Buffer.from(draft),
  });
  await expect(source).toHaveValue(draft);
  await tab(page, 'AI chat').click();
  const preview = page.locator('.source-preview');
  await expect(preview.locator('svg.diagram-text-preview')).toBeVisible();
  await expect(preview.locator('.source-preview-tools button')).toHaveCount(0);
  await expect(navigation).toHaveCount(1);
  const order = () =>
    preview.evaluate((root) => {
      const bar = root
        .querySelector('.canvas-navigation')!
        .getBoundingClientRect();
      const viewport = root
        .querySelector('.source-viewport')!
        .getBoundingClientRect();
      return bar.top >= viewport.bottom - 1
        ? 'bottom'
        : bar.bottom <= viewport.top + 1
          ? 'top'
          : 'overlap';
    });
  expect(await order()).toBe('bottom');
  await button(navigation, 'Reset zoom').click();
  await expect(navigation.locator('output')).toHaveText('100%');
  await button(navigation, 'Zoom in').click();
  await expect(navigation.locator('output')).toHaveText('125%');
  await button(navigation, 'Zoom out').click();
  await button(navigation, 'Fit content').click();
  await page.keyboard.press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings…', exact: true });
  await button(dialog, 'Workspace').click();
  await dialog.locator('#layout-zoom').selectOption('top');
  await button(dialog, 'Close').click();
  expect(await order()).toBe('top');
  await page.keyboard.press('Control+,');
  await dialog.locator('#layout-zoom').selectOption('hidden');
  await button(dialog, 'Close').click();
  await expect(navigation).toHaveCount(0);
  await activateOfficeMenu(page, 'View', 'Reset zoom');
  await activateOfficeMenu(page, 'View', 'Zoom out');
  await expect(preview.locator('output')).toHaveText('80%');
  await tab(page, 'Properties').click();
  await expect(preview).toBeVisible();
  await expect(page.locator('.canvas-stage')).toBeHidden();
  await tab(page, 'Editor').click();
  await expect(source).toHaveValue(draft);
  await expect(canvas).toHaveAttribute('data-camera', camera!);
});
test('consent is per request, proposals never run automatically, and a profile change clears the session', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  await tab(page, 'Editor').click();
  await page.locator('.source-toolbar select').selectOption('mmd');
  const source = page.getByRole('textbox', { name: 'Diagram source' });
  await source.fill('flowchart LR\nA --> B');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    2,
  );
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const saved = await page.evaluate(() => [...window.chatFixture.records]);
  await tab(page, 'AI chat').click();
  await send(page, 'OK');
  const get = () => page.evaluate(() => window.chatFixture.requests);
  expect(await get()).toEqual([
    expect.objectContaining({ source: null, workspace: null, history: [] }),
  ]);
  await chat(page).locator('.ai-add').click();
  await chat(page).getByLabel('Include the current diagram text').check();
  await chat(page).getByLabel('Include recent exchanges').check();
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
  expect(await page.evaluate(() => [...window.chatFixture.records])).toEqual(
    saved,
  );
  await expect(page.locator('.interactive-canvas')).not.toContainText('Final');
  await tab(page, 'AI chat').click();
  await chat(page).locator('.ai-add').click();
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
  await expect(tab(page, 'AI chat')).toHaveCount(0);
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
  await attach(page);
  await send(
    page,
    actions({ op: 'label', page: 'p1', id: 'n1', text: 'Approved' }),
  );
  const unchanged = chat(page).getByRole('status').filter({
    hasText: 'The proposed values already match the project.',
  });
  await expect(unchanged).toBeVisible();
  await expect(
    chat(page).locator('.ai-turn').last().locator('.ai-review'),
  ).toHaveCount(0);
  await activateOfficeMenu(page, 'Edit', 'Undo');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    0,
  );
  const unapproved = actions({
    op: 'renamePage',
    page: 'p1',
    title: 'Unapproved',
  });
  await send(page, unapproved);
  await expect(unchanged).toHaveCount(1);
  await expect(chat(page).locator('.ai-reply').last()).toHaveText(unapproved);
  await expect(chat(page).getByRole('alert').last()).toContainText(
    'Nothing was changed',
  );
  const unknownTool = actions({ op: 'tool', name: 'accounts' });
  await send(page, unknownTool);
  await expect(chat(page).locator('.ai-reply').last()).toHaveText(unknownTool);
  await expect(chat(page).getByRole('alert').last()).toContainText(
    'Nothing was changed',
  );
  await send(page, actions({ op: 'tool', name: 'workspace' }));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(chat(page).locator('.ai-turn pre:visible')).toHaveCount(0);
  await chat(page).locator('.ai-turn').last().getByRole('button').click();
  await expect(page.locator('#layout-pages')).toBeVisible();
});
test('the assistant keeps descriptive names for the nested File commands', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await desktop(page);
  await enable(page);
  for (const [name, label] of [
    ['importDiagram', 'Import diagram from text'],
    ['exportImage', 'Export page image…'],
    ['exportHtml', 'Export HTML…'],
    ['exportStructure', 'Export diagram structure'],
  ]) {
    await send(page, actions({ op: 'tool', name }));
    await expect(
      button(chat(page).locator('.ai-turn').last(), label),
    ).toBeEnabled();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await button(
    chat(page).locator('.ai-turn').last(),
    'Export diagram structure',
  ).click();
  await expect(
    page.getByRole('dialog', { name: 'Export diagram structure' }),
  ).toBeVisible();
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
  // While the second project loads, the last checkbox still belongs to the first.
  const projects = root.locator('.ai-picker .ai-project');
  await expect(projects).toHaveCount(2);
  await projects.nth(1).locator('input').first().check();
  await expect(projects.nth(0).locator('input').first()).toBeChecked();
  await expect(projects.nth(1).locator('input').first()).toBeChecked();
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
  await expect(root.locator('.ai-review summary strong')).toHaveText([
    'Overview',
    'Summary',
  ]);
  await expect(root.locator('.ai-turn pre:visible')).toHaveCount(0);
  await expect(root.locator('.ai-transcript')).not.toContainText('Full reply');
  await expect(root.locator('.ai-transcript')).not.toContainText(
    'Saved on this device',
  );
  for (const review of await root.locator('.ai-review').all()) {
    await button(review, 'Save as a new project copy').click();
    await expect(review).toContainText('Project copy saved locally.');
  }
  const after = await page.evaluate(() => [...window.chatFixture.records]);
  expect(after).toHaveLength(4);
  expect(after.slice(0, 2)).toEqual(before);
  await chat(page).locator('.ai-add').click();
  await root.getByLabel('Include recent exchanges').check();
  await send(page, 'Done');
  await expect(root.locator('.ai-reply')).toHaveText('Done');
  await expect(root.locator('.ai-turn pre:visible')).toHaveCount(0);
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
  await button(dialog, 'OpenAI').click();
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
  await dialog.getByLabel('Model ID', { exact: true }).fill('local-test');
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
  await chat(page).locator('.ai-add').click();
  await home.getByLabel('Include recent exchanges').check();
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
  await send(page, 'Third follow-up.');
  await home.locator('.ai-add').click();
  await home.getByLabel('Include recent exchanges').check();
  await send(page, 'Fourth follow-up.');
  const latest = await page.evaluate(
    () => window.chatFixture.requests.at(-1)?.history as { answer: string }[],
  );
  expect(latest.map((item) => item.answer)).toEqual([
    proposal,
    'A follow-up answer.',
    'Second follow-up.',
    'Third follow-up.',
  ]);
  await home.locator('.ai-document summary').first().click();
  const plan = JSON.parse(
    await home.locator('.ai-document pre').first().innerText(),
  );
  expect(plan.shapes).toMatchObject([{ text: 'Plan' }, { text: 'Build' }]);
  expect(plan.connections).toHaveLength(1);
  await button(home, 'Create and open project').click();
  await expect(tab(page, 'AI chat')).toHaveAttribute('aria-selected', 'true');
  await expect(chat(page)).toContainText('A follow-up answer.');
  await expect(chat(page).locator('.ai-transcript')).toContainText(
    '“Release” is open.',
  );
  await expect(button(chat(page), 'Create and open project')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(saved).toBe(1);
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  await expect(page.locator('.canvas-stage')).not.toHaveAttribute('inert', '');
  await expect(page.locator('.source-projection')).toBeEmpty();
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    2,
  );
  await tab(page, 'Editor').click();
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
  await expect(chat(page).locator('.ai-transcript')).toContainText(
    '“Release” is open.',
  );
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
  await button(page, 'Hide inspector').click();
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
  await expect(chat(page).locator('.ai-transcript')).toContainText(
    '“Release” is open.',
  );
  await send(page, 'flowchart LR\nA --> B');
  await expect(button(chat(page), 'Review in editor')).toBeVisible();
  await attach(page);
  const prompt = chat(page).getByLabel('Your message');
  const attachText = chat(page).getByLabel('Include the current diagram text');
  const includeHistory = chat(page).getByLabel('Include recent exchanges');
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
  await expect(chat(page).locator('.ai-transcript')).toContainText(
    '“Release” is open.',
  );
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
  await expect(chat(page).locator('.ai-transcript')).toContainText(
    '“Release” is open.',
  );
  await expect(button(chat(page), 'Create and open project')).toHaveCount(0);
  expect(await page.evaluate(() => window.chatFixture.records.size)).toBe(2);
});

test('the composer stays below the scrollable conversation and Enter sends only the intended message', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page),
    input = root.getByLabel('Your message');
  await expect(root.locator('.ai-picker')).toBeHidden();
  await expect(root.locator('header')).toHaveCount(0);
  await expect(root).not.toContainText('127.0.0.1');
  await expect(root).not.toContainText('local-test');
  await expect(root.locator('.ai-send')).toHaveAttribute(
    'title',
    /local-test.*127.0.0.1/,
  );
  await input.fill('First');
  await input.press('Shift+Enter');
  await input.pressSequentially('Second');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(input).toHaveValue('First\nSecond');
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(0);
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await expect(root.locator('.ai-reply')).toHaveText('OK');
  await expect(input).toBeFocused();
  await expect(root.locator('.ai-usage')).toHaveCount(0);
  expect(
    await page.evaluate(() => window.chatFixture.requests[0]),
  ).toMatchObject({
    prompt: 'First\nSecond',
    source: null,
    history: [],
    workspace: null,
  });
  await send(page, 'A line of text.\n'.repeat(90));
  await expect(root.locator('.ai-reply').last()).toContainText(
    'A line of text.',
  );
  await expect(root.locator('.ai-send')).toBeInViewport();
  await expect(root.locator('.ai-footer')).toBeInViewport();
  await button(root, 'Settings…').click();
  await expect(page.getByRole('dialog').locator('.ai-settings')).toBeVisible();
});
async function checkAiFormLayout(dialog: Locator) {
  const layout = await dialog.locator('.ai-settings').evaluate((section) => {
    const box = (selector: string) =>
      section.querySelector(selector)!.getBoundingClientRect();
    const bounds = section.getBoundingClientRect();
    const probe = box('.ai-probe');
    const hint = box('.ai-probe-hint');
    const load = box('.ai-model button');
    const reasoning = box('.ai-generation select');
    const tokens = box('.ai-generation input');
    const toggle = box('.ai-memory input');
    return {
      fits: section.scrollWidth <= section.clientWidth + 1,
      hintWidth: hint.width / bounds.width,
      aligned: Math.abs(probe.right - load.right) < 1,
      sameHeight: Math.abs(reasoning.height - tokens.height) < 1,
      toggleRatio: toggle.width / toggle.height,
    };
  });
  expect(layout.fits).toBe(true);
  expect(layout.hintWidth).toBeGreaterThan(0.45);
  expect(layout.aligned).toBe(true);
  expect(layout.sameHeight).toBe(true);
  expect(layout.toggleRatio).toBeGreaterThan(1.3);
}

test('compact AI tabs keep the connection, unsaved values and keyboard focus', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  const view = dialog.locator('.ai-settings');
  const tabs = view.getByRole('tab');
  const replies = tabs.nth(0);
  const models = tabs.nth(1);
  const privacy = tabs.nth(2);
  await expect(tabs).toHaveCount(3);
  await expect(view.locator('details, summary')).toHaveCount(0);
  await expect(replies).toHaveAttribute('aria-selected', 'true');
  await dialog.getByLabel('Model ID', { exact: true }).fill('local-test');
  const tokens = dialog.getByLabel('Reply limit (tokens)');
  await tokens.fill('512');
  await replies.press('ArrowRight');
  await expect(models).toBeFocused();
  await expect(view.getByRole('tabpanel')).toHaveAccessibleName(
    /Models in chat/,
  );
  const draft = view.getByLabel('One model ID per line');
  await draft.fill('custom/one');
  await models.press('End');
  await expect(privacy).toBeFocused();
  await expect(view.getByRole('tabpanel')).toHaveAccessibleName('Privacy');
  await expect(dialog.getByLabel('Model ID', { exact: true })).toHaveValue(
    'local-test',
  );
  await privacy.press('ArrowRight');
  await expect(replies).toBeFocused();
  await expect(tokens).toHaveValue('512');
  await tokens.fill('0');
  await models.click();
  await expect(draft).toHaveValue('custom/one');
  await button(dialog, 'Save and enable').click();
  await expect(replies).toHaveAttribute('aria-selected', 'true');
  await expect(tokens).toBeVisible();
  await expect(view.getByRole('alert')).toContainText('128');
  await tokens.fill('512');
  await page.setViewportSize({ width: 390, height: 780 });
  for (const tab of [models, privacy, replies]) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(view.getByRole('tabpanel')).toHaveCount(1);
    expect(
      await view.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
  }
  expect(await page.evaluate(() => window.chatFixture.lookups)).toEqual([]);
  expect(await page.evaluate(() => window.chatFixture.probes)).toEqual([]);
});

test('AI settings follow the same interface scale as General', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1050 });
  await desktop(page);
  const dialog = await settings(page);
  const metrics = () =>
    dialog.evaluate((root) => {
      const section = root.querySelector(
        '.office-settings-content > section:not([hidden])',
      )!;
      const field = section.querySelector('select')!;
      return {
        width: root.getBoundingClientRect().width,
        height: field.getBoundingClientRect().height,
        font: getComputedStyle(field).fontSize,
        heading: getComputedStyle(section.querySelector('h3')!).fontSize,
      };
    });
  for (const scale of [100, 125, 150, 175, 200]) {
    await button(dialog, 'General').click();
    await dialog
      .getByLabel('Interface scale', { exact: true })
      .selectOption(String(scale));
    const general = await metrics();
    await button(dialog, 'AI').click();
    expect(await metrics()).toEqual(general);
    await checkAiFormLayout(dialog);
  }
});
test('a compatible base path survives discovery, connection testing and chat but a changed path clears the key hint', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  await button(dialog, 'OpenAI compatible').click();
  const server = dialog.getByLabel('API server');
  const key = dialog.getByLabel('API key', { exact: true });
  const url = 'https://openrouter.ai/api/v1';
  await expect(server).toHaveAttribute('title', /openrouter[.]ai/);
  await server.fill(url + '/models');
  await button(dialog, 'Load models').click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Check the server address',
  );
  await server.fill(url + '/');
  await expect(key).toBeVisible();
  await button(dialog, 'Load models').click();
  const model = 'example/large:free';
  await dialog.getByLabel('Choose a model').selectOption({ label: model });
  await button(dialog, 'Test connection').click();
  await expect(dialog.getByRole('alert')).toContainText('Enter an API key');
  await key.fill('temporary-test-value');
  await button(dialog, 'Load models').click();
  await server.fill(url);
  await expect(key).toHaveValue('temporary-test-value');
  await expect(dialog.getByLabel('Choose a model')).toHaveValue(model);
  await expect(dialog.locator('.ai-features')).toContainText(
    'Native tool calls',
  );
  await dialog.getByRole('combobox', { name: 'Reasoning' }).selectOption('off');
  await button(dialog, 'Test connection').click();
  await expect(dialog.locator('.ai-success')).toBeVisible();
  expect(await page.evaluate(() => window.chatFixture.probeReasoningOff)).toBe(
    false,
  );
  expect(await page.evaluate(() => window.chatFixture.probes)).toEqual([model]);
  await button(dialog, 'Save and enable').click();
  await expect(key).toHaveValue('');
  await expect(key).toHaveAttribute('placeholder', /reuse/);
  await server.fill(url + '/other');
  await expect(dialog.locator('.ai-features')).toHaveCount(0);
  await expect(key).not.toHaveAttribute('placeholder', /reuse/);
  await button(dialog, 'Close').click();
  await openChat(page);
  await chat(page).getByLabel('Your message').fill('Review the flow');
  await chat(page).locator('.ai-send').click();
  await expect(chat(page).locator('.ai-reply')).toHaveText('OK');
  const request = await page.evaluate(() => window.chatFixture.requests[0]);
  expect(request.profile).toMatchObject({
    provider: 'compatible',
    origin: url,
    model,
    modelFeatures: {
      [model]: { tools: true, reasoning: false, images: false },
    },
  });
  expect(JSON.stringify(request)).not.toContain('temporary-test-value');
});
test('select a provider, retrieve its models on demand and opt into follow-up context per saved profile', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  for (const name of [
    'OpenAI',
    'Anthropic · Claude',
    'Ollama',
    'OpenAI compatible',
  ]) {
    await expect(button(dialog, name)).toBeVisible();
  }
  for (const name of ['OpenAI', 'Anthropic · Claude']) {
    await button(dialog, name).click();
    await expect(dialog.getByLabel('API server')).toHaveAttribute(
      'readonly',
      '',
    );
    await expect(dialog.getByLabel('API key')).toHaveAttribute(
      'type',
      'password',
    );
    await dialog.getByLabel('API key').fill('temporary-test-value');
    await dialog.getByLabel('Model ID', { exact: true }).fill('fixture');
    await button(dialog, 'Save and enable').click();
    await expect(dialog.getByLabel('API key')).toHaveValue('');
  }
  await button(dialog, 'OpenAI compatible').click();
  await expect(dialog.getByLabel('API server')).toHaveValue(
    'http://127.0.0.1:1234',
  );
  await expect(dialog.getByLabel('API key (optional)')).toHaveValue('');
  await checkAiFormLayout(dialog);
  expect(await page.evaluate(() => window.chatFixture.lookups)).toHaveLength(0);
  await button(dialog, 'Load models').click();
  await dialog
    .getByLabel('Choose a model')
    .selectOption({ label: 'example:small' });
  await expect(dialog.getByLabel('Choose a model')).toHaveValue(
    'example:small',
  );
  await expect(dialog.getByLabel('Model ID', { exact: true })).toHaveCount(0);
  await checkAiFormLayout(dialog);
  await dialog.getByLabel('Choose a model').selectOption({ label: 'Custom' });
  await dialog.getByLabel('Model ID', { exact: true }).fill('example:small');
  expect(await page.evaluate(() => window.chatFixture.lookups)).toEqual([
    'compatible',
  ]);
  const key = dialog.getByLabel('API key (optional)');
  await key.fill('temporary-test-value');
  await button(dialog, 'Load models').click();
  await expect(dialog.getByLabel('Choose a model')).toBeVisible();
  await dialog.getByLabel('API server').fill('https://models.example.org');
  await expect(key).toHaveValue('');
  await expect(
    dialog.getByLabel('Choose a model').locator('option'),
  ).toHaveCount(1);
  await expect(dialog.getByLabel('Model ID', { exact: true })).toHaveValue(
    'example:small',
  );
  expect(await page.evaluate(() => window.chatFixture.probes)).toHaveLength(0);
  await page.evaluate(() => {
    window.chatFixture.refuse = true;
  });
  await button(dialog, 'Test connection').click();
  await expect(dialog.getByRole('alert')).toContainText('Access denied');
  await page.evaluate(() => {
    window.chatFixture.refuse = false;
  });
  await button(dialog, 'Test connection').click();
  await expect(dialog.locator('.ai-success')).toBeVisible();
  expect(await page.evaluate(() => window.chatFixture.probes)).toEqual([
    'example:small',
    'example:small',
  ]);
  await dialog.getByLabel('Model ID', { exact: true }).fill('example:other');
  await expect(dialog.locator('.ai-success')).toHaveCount(0);
  await dialog.getByLabel('Model ID', { exact: true }).fill('example:small');
  const tokens = dialog.getByLabel('Reply limit (tokens)');
  await tokens.fill('0');
  await button(dialog, 'Save and enable').click();
  await expect(dialog.getByRole('alert')).toContainText('128');
  await tokens.fill('1024');
  const timeout = dialog.getByLabel('Reply timeout (min)');
  await expect(timeout).toHaveValue('10');
  await timeout.fill('61');
  await button(dialog, 'Save and enable').click();
  await expect(dialog.getByRole('alert')).toContainText('1 to 60');
  await timeout.fill('25');
  await key.fill('temporary-test-value');
  await button(dialog, 'Test connection').click();
  await expect(dialog.locator('.ai-success')).toBeVisible();
  const windowSize = dialog.getByLabel('Context window (tokens)');
  await windowSize.fill('0');
  await button(dialog, 'Save and enable').click();
  await expect(dialog.getByRole('alert')).toContainText('positive context');
  await expect(key).toHaveValue('temporary-test-value');
  await windowSize.fill('32768');
  await dialog.getByLabel('Include recent exchanges by default').check();
  await button(dialog, 'Save and enable').click();
  await expect(dialog.locator('.ai-state')).toContainText('example:small');
  await expect(button(dialog, 'Anthropic · Claude')).toHaveAttribute(
    'title',
    'fixture',
  );
  await expect(button(dialog, 'OpenAI')).toHaveAttribute('title', 'fixture');
  expect(await page.evaluate(() => window.chatFixture.requests)).toHaveLength(
    0,
  );
  await button(dialog, 'Close').click();
  await openChat(page);
  const root = chat(page);
  const input = root.getByLabel('Your message');
  for (const prompt of ['Hello', 'How?', 'Stop']) {
    if (prompt === 'Stop') {
      await root.locator('.ai-add').click();
      await root.getByLabel('Include recent exchanges').uncheck();
    }
    await input.fill(prompt);
    await input.press('Enter');
    await expect(root.locator('.ai-turn').last()).toContainText('OK');
    await expect(root.locator('.ai-turn').last()).toContainText(prompt);
  }
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests[1]).toMatchObject({
    history: [{ prompt: 'Hello', answer: 'OK' }],
    profile: { maxTokens: 1024, timeoutMinutes: 25, provider: 'compatible' },
  });
  expect(requests[2]).toMatchObject({ history: [] });
  expect(JSON.stringify(requests)).not.toContain('temporary-test-value');
  await root.locator('.ai-add').click();
  const consent = root.getByLabel('Include recent exchanges');
  await expect(consent).toBeChecked();
  await consent.uncheck();
  await page.evaluate(() => {
    window.chatFixture.networkError = true;
  });
  await input.fill('Retry without history');
  await input.press('Enter');
  await expect(root.getByRole('alert')).toBeVisible();
  await expect(input).toHaveValue('Retry without history');
  await page.evaluate(() => {
    window.chatFixture.networkError = false;
  });
  await input.press('Enter');
  await expect(root.locator('.ai-turn').last()).toContainText('OK');
  await expect(root.getByRole('alert')).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      window.chatFixture.requests.slice(-2).map((r) => r.history),
    ),
  ).toEqual([[], []]);
});

test('progress, opt-in token totals and public summaries stay outside the outgoing conversation', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  await dialog.getByLabel('Model ID', { exact: true }).fill('local-test');
  await dialog.getByRole('combobox', { name: 'Reasoning' }).selectOption('off');
  await dialog.getByLabel('Context window (tokens)').fill('1024');
  await dialog.getByLabel('Show token usage').check();
  await button(dialog, 'Save and enable').click();
  await expect(dialog.locator('.ai-state')).toContainText('local-test');
  await button(dialog, 'Close').click();
  await openChat(page);
  const root = chat(page),
    input = root.getByLabel('Your message');
  await page.evaluate(() => {
    window.chatFixture.pause = true;
  });
  await input.fill('My first message');
  await input.press('Enter');
  await expect(root.locator('time')).toBeVisible();
  await expect(button(root, 'Send to Ollama')).toHaveCount(0);
  await expect(button(root, 'Stop request')).toBeEnabled();
  await page.evaluate(() => window.chatFixture.paused[0].release());
  await expect(root.locator('time')).toHaveCount(0);
  const usage = root.locator('.ai-usage');
  await expect(usage).toContainText('↑ 400');
  await expect(usage).toContainText('↓ 112');
  await expect(usage).toContainText('Context 50%');
  await expect(usage).toContainText('Reasoning 20');
  await root.locator('.ai-summary summary').click();
  await expect(root.locator('.ai-summary p')).toHaveText(
    'Short public summary',
  );
  await root.locator('.ai-add').click();
  await root.locator('.ai-memory-preview summary').click();
  await expect(root.locator('.ai-memory-preview')).toContainText(
    'My first message',
  );
  await root.getByLabel('Include recent exchanges').check();
  await page.evaluate(() => {
    window.chatFixture.pause = false;
  });
  await send(page, 'Done');
  const second = await page.evaluate(() => window.chatFixture.requests[1]);
  expect(second).toMatchObject({
    profile: { reasoningOff: true },
    history: [{ prompt: 'My first message', answer: 'OK' }],
  });
  expect(JSON.stringify(second)).not.toContain('Short public summary');
});

test('turning off AI keeps the model on screen in sync with connection tests and activation', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  await dialog.getByLabel('Model ID', { exact: true }).fill('example:small');
  const save = button(dialog, 'Save and enable');
  await save.click();
  const footer = dialog.locator('.dialog-actions');
  await expect(footer.getByRole('button')).toHaveText([
    'Remove profile…',
    'Close',
    'Save and enable',
  ]);
  await button(dialog, 'Load models').click();
  const select = dialog.getByLabel('Choose a model');
  await select.selectOption('example:large');
  await button(dialog, 'Turn off AI').click();
  await expect(dialog.locator('.ai-state')).toHaveText('AI is off');
  await expect(select).toHaveValue('example:large');
  await button(dialog, 'Test connection').click();
  await expect(dialog.locator('.ai-success')).toBeVisible();
  expect(await page.evaluate(() => window.chatFixture.probes)).toEqual([
    'example:large',
  ]);
  await save.click();
  await expect(dialog.locator('.ai-state')).toContainText('example:large');
});

test('model IDs, local filters and model changes preserve only the chosen provider session', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  const save = button(dialog, 'Save and enable');
  await button(dialog, 'OpenAI compatible').click();
  const longId = 'personal/' + 'model-'.repeat(25);
  await dialog.getByLabel('Model ID', { exact: true }).fill(longId);
  await save.click();
  await button(dialog, 'Ollama').click();
  await button(dialog, 'Load models').click();
  await dialog.getByLabel('Choose a model').selectOption('example:small');
  const panel = dialog.locator('.ai-model-list');
  await dialog.getByRole('tab', { name: /Models in chat/ }).click();
  await panel
    .getByLabel('One model ID per line')
    .fill('custom/one\ncustom/two\ncustom/one');
  await panel.locator('.ai-model-add button').click();
  await panel.getByRole('checkbox', { name: 'custom/two' }).uncheck();
  await button(panel, 'Regular expressions').click();
  const expression = panel.getByRole('textbox', {
    name: 'Regular expressions',
  });
  await expression.fill('[');
  await button(panel, 'Add matches').click();
  await expect(panel.getByRole('alert')).toContainText('regular expressions');
  await expression.fill('^example:large$\n^unused$');
  await button(panel, 'Add matches').click();
  await expect(
    panel.getByRole('checkbox', { name: 'example:large' }),
  ).toBeChecked();
  await dialog.getByRole('tab', { name: 'Replies and history' }).click();
  await save.click();
  await button(dialog, 'Close').click();
  await openChat(page);
  const root = chat(page);
  const model = root.getByLabel('Chat model');
  await expect(model.locator('option')).toHaveCount(4);
  const labelHeight = await model.evaluate((element) => {
    const style = getComputedStyle(element);
    return (
      (element.clientHeight -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom)) /
      parseFloat(style.fontSize)
    );
  });
  expect(labelHeight).toBeGreaterThanOrEqual(1.8);
  async function checkPlacement() {
    const box = (await model.boundingBox())!;
    const send = (await root.locator('.ai-send').boundingBox())!;
    const controls = (await root.locator('.ai-controls').boundingBox())!;
    const gap = send.x - box.x - box.width;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(16);
    expect(
      Math.abs(box.y + box.height / 2 - send.y - send.height / 2),
    ).toBeLessThan(2);
    expect(send.x + send.width).toBeLessThanOrEqual(
      controls.x + controls.width + 1,
    );
    expect(box.width).toBeGreaterThan(40);
  }
  await checkPlacement();
  await send(page, 'Local reply');
  const input = root.getByLabel('Your message');
  await input.fill('Ollama draft');
  await root.locator('.ai-add').click();
  await root.getByLabel('Include recent exchanges').check();
  await model.selectOption('ollama:example:large');
  await expect(model).toHaveValue('ollama:example:large');
  await expect(root).toContainText('Local reply');
  await expect(input).toHaveValue('Ollama draft');
  await expect(root.getByLabel('Include recent exchanges')).not.toBeChecked();
  await model.selectOption('compatible:' + longId);
  await expect(model).toHaveValue('compatible:' + longId);
  const controls = root.locator('.ai-controls');
  await controls.evaluate((el) => {
    el.style.maxWidth = '15em';
  });
  await checkPlacement();
  await expect(model).toHaveAttribute('title', new RegExp(longId));
  await controls.evaluate((el) => el.style.removeProperty('max-width'));
  await expect(input).toHaveValue('');
  await expect(root).not.toContainText('Local reply');
  await input.fill('Other draft');
  await model.selectOption('ollama:custom/one');
  await expect(input).toHaveValue('Ollama draft');
  await expect(root).toContainText('Local reply');
  await page.evaluate(() => {
    window.chatFixture.refuse = true;
  });
  await model.selectOption('compatible:' + longId);
  await expect(root.getByRole('alert')).toBeVisible();
  await expect(model).toHaveValue('ollama:custom/one');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({
    profile: { provider: 'ollama', model: 'custom/one' },
    history: [],
  });
});

test('the preview and outgoing history agree on model capacity, attachments and an unknown window', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  await button(dialog, 'Load models').click();
  const model = dialog.getByLabel('Choose a model');
  await model.selectOption('example:small');
  await expect(dialog.getByLabel('Context window (tokens)')).toHaveValue(
    '7245',
  );
  const panel = dialog.locator('.ai-model-list');
  await dialog.getByRole('tab', { name: /Models in chat/ }).click();
  await button(panel, 'Select all').click();
  await panel.getByLabel('One model ID per line').fill('unknown');
  await panel.locator('.ai-model-add button').click();
  await dialog.getByRole('tab', { name: 'Replies and history' }).click();
  await dialog.getByLabel('History length').selectOption('auto');
  await dialog.getByLabel('Include recent exchanges by default').check();
  const limit = dialog.getByLabel('Maximum exchanges');
  await limit.fill('51');
  await button(dialog, 'Save and enable').click();
  await expect(dialog.getByRole('alert')).toContainText('50');
  await limit.fill('2');
  await button(dialog, 'Save and enable').click();
  await button(dialog, 'Close').click();
  await openChat(page);
  const root = chat(page);
  const picker = root.getByLabel('Chat model');
  const input = root.getByLabel('Your message');
  async function ask(prompt: string) {
    await input.fill(prompt);
    await input.press('Enter');
    await expect(input).toHaveValue('');
  }
  await ask('1');
  await ask('2');
  await input.fill('3');
  await root.locator('.ai-add').click();
  await expect(root.locator('.ai-memory-preview summary')).toContainText(
    '1 of 2',
  );
  await root.locator('.ai-memory-preview summary').click();
  await expect(root.locator('.ai-memory-preview bdi')).toHaveText('2');
  await input.fill('x'.repeat(100));
  await expect(root.locator('.ai-memory-preview bdi')).toHaveCount(0);
  await ask('3');
  await picker.selectOption('ollama:example:large');
  await ask('4');
  await picker.selectOption('ollama:unknown');
  await root.locator('.ai-add').click();
  await expect(root).toContainText('No history included');
  await ask('5');
  const actual = await page.evaluate(() =>
    window.chatFixture.requests.map((r) =>
      (r.history as { prompt: string }[]).map((h) => h.prompt),
    ),
  );
  expect(actual).toEqual([[], ['1'], ['2'], ['2', '3'], []]);
});

test('a fresh model list updates reported sizes but preserves manual sizes and cleared fields after reopening', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  const refresh = button(dialog, 'Load models');
  const model = dialog.getByLabel('Choose a model');
  const size = dialog.getByLabel('Context window (tokens)');
  await refresh.click();
  await model.selectOption('example:small');
  const panel = dialog.locator('.ai-model-list');
  await dialog.getByRole('tab', { name: /Models in chat/ }).click();
  await button(panel, 'Select all').click();
  await dialog.getByRole('tab', { name: 'Replies and history' }).click();
  await model.selectOption('example:large');
  await size.fill('65536');
  await button(dialog, 'Save and enable').click();
  await button(dialog, 'Close').click();
  await settings(page);
  await page.evaluate(() => {
    window.chatFixture.smallWindow = 4096;
  });
  await refresh.click();
  await expect(size).toHaveValue('65536');
  await model.selectOption('example:small');
  await expect(size).toHaveValue('4096');
  await size.fill('');
  await button(dialog, 'Save and enable').click();
  await button(dialog, 'Close').click();
  await settings(page);
  await refresh.click();
  await expect(size).toHaveValue('');
});

const textFile = (name: string, text: string) => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(text),
});

const stopped = (root: Locator) =>
  root.getByRole('status').filter({ hasText: 'Request stopped.' });

async function stopRequest(root: Locator, action: string) {
  const stop = button(root, 'Stop request');
  await expect(stop).toBeEnabled();
  await expect(button(root, action)).toHaveCount(0);
  await stop.click();
  await expect(stopped(root)).toHaveText('Request stopped.');
  await expect(root.getByRole('alert')).toHaveCount(0);
  await expect(stop).toHaveCount(0);
  await expect(button(root, action)).toBeEnabled();
}

async function expectPausedRequests(page: Page, commands: string[]) {
  const { calls, cancellations } = await page.evaluate(() => ({
    calls: window.chatFixture.paused.map(({ command, requestId }) => ({
      command,
      requestId,
    })),
    cancellations: window.chatFixture.cancellations,
  }));
  expect(calls.map((call) => call.command)).toEqual(commands);
  const ids = calls.map((call) => call.requestId);
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids)
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  return { ids, cancellations };
}

async function grantProjectAccess(
  root: Locator,
  mode: 'current' | 'selected' | 'all' = 'current',
) {
  await root.locator('.ai-add').click();
  const access = root.getByLabel('Project access', { exact: true });
  await expect(access).toHaveValue('manual');
  await access.selectOption(mode);
  if (mode === 'selected') {
    const projects = root.locator('.ai-access input[type=checkbox]');
    await expect(projects).toHaveCount(2);
    for (const project of await projects.all()) await project.check();
  }
  await expect(button(root, 'Revoke project access')).toHaveCount(0);
  await button(root, 'Grant access').click();
  await expect(access).toBeHidden();
  await expect(button(root, 'Revoke project access')).toBeVisible();
}

function nativeNetwork() {
  const shapes = ['Router', 'Desktop', 'Laptop'].map((text, index) => ({
    id: 's' + index,
    layer: 'base',
    kind: ['isometric-router', 'isometric-monitor', 'isometric-laptop'][index],
    text,
    x: index * 240,
    y: index === 1 ? 80 : 0,
    width: 140,
    height: 96,
    style: { labelPosition: 'below' },
  }));
  const connections = ['s1', 's2'].map((shape, index) => ({
    id: 'link' + index,
    layer: 'base',
    from: { shape: 's0' },
    to: { shape },
    label: index ? 'WLAN' : 'LAN',
    arrow: false,
  }));
  return { layers: [{ id: 'base', title: 'Geräte' }], shapes, connections };
}

test('native page JSON creates an editable network with custom layout and links', async ({
  page,
}, testInfo) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await send(
    page,
    actions({
      op: 'createProject',
      title: 'Heimnetz',
      documents: [
        {
          title: 'Netzwerk',
          pages: [
            {
              title: 'Topologie',
              format: 'json',
              ...nativeNetwork(),
            },
          ],
        },
      ],
    }),
  );
  expect(
    await page.evaluate(() => window.chatFixture.requests.at(-1)?.format),
  ).toBe('json');
  await root.locator('.ai-document summary').click();
  await expect(root.locator('.ai-document pre')).toContainText(
    'isometric-router',
  );
  await button(root, 'Create and open project').click();
  await expect(root).toContainText('“Heimnetz” is open.');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    3,
  );
  await expect(
    page.locator('.interactive-canvas [data-connection-id]'),
  ).toHaveCount(2);
  await tab(page, 'Editor').click();
  const code = page.getByRole('textbox', { name: 'Page code' });
  const saved = JSON.parse(await code.inputValue());
  expect(saved.shapes[1]).toMatchObject({
    kind: 'isometric-monitor',
    x: 240,
    y: 80,
  });
  expect(saved.connections[1].to.shape).toBe(saved.shapes[2].id);
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({
      path: testInfo.outputPath('ai-native-network.png'),
    });
});

test('full access lays out a home network with complete labels below devices and uncrossed links', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1680, height: 980 });
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  const devices = [
    ['router', 'Router'],
    ['switch', 'Switch'],
    ['monitor', 'PC 1'],
    ['monitor', 'PC 2'],
    ['monitor', 'PC 3'],
    ['access-point', 'WLAN Access Point'],
  ];
  // The model put the access point beyond the PCs. Its uplink crosses
  // the switch's downlinks, and device names are inside the symbols.
  const shapes = devices.map(([kind, text], i) => ({
    id: 's' + i,
    kind: 'isometric-' + kind,
    layer: 'base',
    text,
    x: (i < 2 ? i : i - 2) * 140,
    y: i < 2 ? 0 : 150,
    width: 100,
    height: 80,
  }));
  const sources = [0, 1, 1, 1, 0];
  const connections = sources.map((source, i) => ({
    id: 'link' + i,
    layer: 'base',
    from: { shape: 's' + source },
    to: { shape: 's' + (i + 1) },
    label: i === 0 ? 'LAN' : i === 4 ? 'WLAN' : '',
    arrow: false,
  }));
  const network = {
    title: 'Topologie',
    format: 'json',
    layers: [{ id: 'base', title: 'Geräte' }],
    shapes,
    connections,
  };
  await send(
    page,
    actions({
      op: 'createProject',
      title: 'Heimnetzwerk',
      documents: [{ title: 'Netzwerk', pages: [network] }],
    }),
    'Erstelle ein neues Projekt „Heimnetzwerk“ mit Router, Switch, drei PCs und einem WLAN Access Point.',
  );
  await expect(root).toContainText('“Heimnetzwerk” is open.');
  const canvas = page.locator('.interactive-canvas');
  const nodes = canvas.locator('[data-node-id]');
  const links = canvas.locator('.scene-connection');
  await expect(nodes).toHaveCount(6);
  await expect(links).toHaveCount(5);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({
      path: testInfo.outputPath('ai-home-network.png'),
    });
  const labels = await nodes.evaluateAll((items) =>
    items.map((item) => {
      const symbol = item.querySelector('.scene-node')!.getBoundingClientRect();
      const text = item.querySelector<SVGGraphicsElement>('.scene-label')!;
      const box = text.getBoundingClientRect();
      const content = text.firstElementChild!;
      const clip = item.querySelector<SVGRectElement>('clipPath rect');
      return {
        text: text.textContent?.replace(/\s/g, ''),
        below: box.top > symbol.bottom,
        fits:
          box.width > 0 &&
          (text instanceof SVGForeignObjectElement
            ? content.scrollWidth <= content.clientWidth + 1 &&
              content.scrollHeight <= content.clientHeight + 1
            : text.getBBox().width <= clip!.width.baseVal.value + 1 &&
              text.getBBox().height <= clip!.height.baseVal.value + 1),
      };
    }),
  );
  expect(labels).toEqual(
    devices.map(([, text]) => ({
      text: text.replace(/\s/g, ''),
      below: true,
      fits: true,
    })),
  );
  const crossing = await links.evaluateAll((items: SVGPathElement[]) => {
    const side = (a: DOMPoint, b: DOMPoint, p: DOMPoint) =>
      (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const lines = items.map((path) => [
      path.getPointAtLength(0),
      path.getPointAtLength(path.getTotalLength()),
    ]);
    return lines.some(([a, b], i) =>
      lines
        .slice(i + 1)
        .some(
          ([c, d]) =>
            side(a, b, c) * side(a, b, d) < 0 &&
            side(c, d, a) * side(c, d, b) < 0,
        ),
    );
  });
  expect(crossing).toBe(false);
  await tab(page, 'Editor').click();
  const code = page.getByRole('textbox', { name: 'Page code' });
  const saved = JSON.parse(await code.inputValue());
  expect(saved.shapes).toMatchObject(
    shapes.map(({ kind, text }) => ({
      kind,
      text,
      style: { labelPosition: 'below' },
    })),
  );
  expect(saved.connections).toMatchObject(
    sources.map((source, i) => ({
      from: { shape: saved.shapes[source].id },
      to: { shape: saved.shapes[i + 1].id },
    })),
  );
});

function companyNetwork() {
  const shape = (
    id: string,
    kind: string,
    text: string,
    x: number,
    y: number,
    width = 160,
    height = 90,
  ) => ({
    id,
    kind,
    text,
    x,
    y,
    width,
    height,
    layer: 'net',
    style: {
      strokeWidth: 2,
      fontSize:
        kind === 'cloud' ? 14 : kind === 'isometric-access-point' ? 11 : 12,
      ...(kind.startsWith('isometric-') && { labelPosition: 'below' }),
    },
  });
  const shapes = [
    shape('cloud', 'cloud', 'Internet', 360, 0, 200, 100),
    shape('router', 'isometric-router', 'Edge-Router', 380, 160),
    shape('fw', 'rectangle', 'Firewall', 380, 310, 160, 80),
    shape('core', 'isometric-switch', 'Core-Switch', 380, 460),
    shape('b1sw', 'isometric-switch', 'Gebäude A Verteilung', 60, 640),
    shape('b2sw', 'isometric-switch', 'Gebäude B Verteilung', 700, 640),
  ];
  const links = [
    ['cloud', 'router', 'WAN'],
    ['router', 'fw'],
    ['fw', 'core'],
    ['core', 'b1sw', 'Trunk A'],
    ['core', 'b2sw', 'Trunk B'],
  ];
  // Both buildings intentionally reuse the same three floor labels.
  for (const [building, left] of [-140, 500].entries()) {
    const prefix = 'b' + (building + 1);
    for (const [floor, name] of ['AP EG', 'AP 1.OG', 'AP 2.OG'].entries()) {
      const id = prefix + 'ap' + (floor ? floor + 1 : '');
      shapes.push(
        shape(
          id,
          'isometric-access-point',
          name,
          left + floor * 200,
          820,
          140,
          80,
        ),
      );
      links.push([prefix + 'sw', id]);
    }
  }
  shapes.push(
    shape('srv', 'isometric-server', 'Server-Zone', 620, 310, 140, 100),
  );
  links.push(['fw', 'srv', 'DMZ']);
  const connections = links.map(([from, to, label], i) => ({
    id: 'c' + (i + 1),
    layer: 'net',
    from: { shape: from },
    to: { shape: to },
    label,
    arrow: true,
  }));
  const colors = shapes.map(({ id }) => {
    if (id === 'cloud') return { fill: '#e1f5fe', stroke: '#01579b' };
    if (id === 'fw') return { fill: '#fff3e0', stroke: '#e65100' };
    if (id === 'core') return { fill: '#e8f5e9', stroke: '#2e7d32' };
    if (id.endsWith('sw')) return { fill: '#ecf8e7', stroke: '#2e7d32' };
    if (id === 'srv') return { fill: '#f3e5f5', stroke: '#6a1b9a' };
    return { fill: '#e3f2fd', stroke: '#01579b' };
  });
  const paint = (item: { style: object }, i: number) => ({
    ...item,
    style: { ...item.style, ...colors[i] },
  });
  const reply = (colored: boolean) => {
    const network = {
      title: 'Übersicht',
      format: 'json',
      layers: [{ id: 'net', title: 'Netzwerk' }],
      shapes: colored ? shapes.map(paint) : shapes,
      connections,
    };
    return actions({
      op: 'createProject',
      title: 'Firmennetzwerk',
      documents: [{ title: 'Netzwerktopologie', pages: [network] }],
    });
  };
  return { reply, paint };
}

test('full access reviews a repaired recoloring of a two-building network without duplicating it', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1840, height: 1180 });
  await desktop(page, false, true);
  await enable(page, false);
  await button(page, 'AI chat').click();
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  const { reply, paint } = companyNetwork();
  const projects = () =>
    page.evaluate(() => [...window.chatFixture.records.keys()]);
  const readPage = async () => {
    await tab(page, 'Editor').click();
    const code = page.getByRole('textbox', { name: 'Page code' });
    const data = JSON.parse(await code.inputValue());
    await tab(page, 'AI chat').click();
    return data;
  };
  await send(
    page,
    reply(false),
    'Erstelle ein Firmennetzwerk für zwei Gebäude mit jeweils drei Etagen.',
  );
  await expect(root).toContainText('“Firmennetzwerk” is open.');
  const ids = await projects();
  expect(ids).toHaveLength(1);
  const original = await readPage();
  expect(original.shapes).toHaveLength(13);
  expect(original.connections).toHaveLength(12);

  // The provider repeated createProject with new colors and an extra closing pair.
  await send(page, reply(true) + ']}', 'Kannst du alles sinnvoll färben?');
  const review = root.locator('.ai-review');
  await expect(review).toContainText(
    'Review this proposal before applying it.',
  );
  await expect(button(root, 'Create and open project')).toHaveCount(0);
  expect(await projects()).toEqual(ids);
  expect(await readPage()).toEqual(original);
  await button(review, 'Apply to this project').click();
  await expect(review).toContainText('Changes applied.');
  expect(await projects()).toEqual(ids);
  if (process.env.KOXORA_CAPTURE) {
    await activateOfficeMenu(page, 'View', 'Fit content');
    await page.screenshot({
      path: testInfo.outputPath('ai-company-network.png'),
    });
  }
  const painted = { ...original, shapes: original.shapes.map(paint) };
  expect(await readPage()).toEqual(painted);
  await send(page, reply(true), 'Use the same colors.');
  await expect(root.locator('.ai-turn').last()).toContainText('already match');
  expect(await projects()).toEqual(ids);

  await send(
    page,
    actions(
      { op: 'color', page: 'p1', id: 'n2', fill: '#b1d5ff', stroke: '#174390' },
      { op: 'color', page: 'p1', id: 'c1', stroke: '#046db8' },
    ),
    'Use blue for the router and its uplink.',
  );
  await expect(root.locator('.ai-turn').last()).toContainText(
    'Changes applied.',
  );
  const blue = await readPage();
  expect(blue.shapes[1].style).toMatchObject({
    fill: '#b1d5ff',
    stroke: '#174390',
  });
  expect(blue.connections[0].style).toMatchObject({ stroke: '#046db8' });
  await activateOfficeMenu(page, 'Edit', 'Undo');
  expect(await readPage()).toEqual(painted);
  expect(await projects()).toEqual(ids);
});

test('all-project access still requires review for a styled home network in a prose reply', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  const create = button(root, 'Create and open project');
  const saved = () => page.evaluate(() => window.chatFixture.records.size);
  const text = [
    'flowchart LR',
    'R[Router] --> D1[Desktop 1]',
    'R --> D2[Desktop 2]',
    'R --> D3[Desktop 3]',
    'R --> D4[Desktop 4]',
    'R --> D5[Desktop 5]',
    'R --> W1[WLAN Client 1]',
    'R --> W2[WLAN Client 2]',
    'R --> W3[WLAN Client 3]',
    'style R fill:#f96,stroke:#333,stroke-width:2px',
    'style D1 fill:#bbb',
    'style D2 fill:#bbb',
    'style D3 fill:#bbb',
    'style D4 fill:#bbb',
    'style D5 fill:#bbb',
    'style W1 fill:#ccf',
    'style W2 fill:#ccf',
    'style W3 fill:#ccf',
  ].join('\n');
  const reply = [
    'Servus! Gerne erstelle ich dir ein neues Projekt mit einem einfachen Heimnetzwerk-Diagramm. Hier ist die Aktion als standalone JSON:',
    '```json',
    JSON.stringify({
      actions: [
        {
          op: 'createProject',
          title: 'Heimnetzwerk',
          documents: [
            {
              title: 'Netzwerk',
              pages: [{ title: 'Topologie', format: 'mmd', text }],
            },
          ],
        },
      ],
    }),
  ].join('\n');
  await page.evaluate(() => {
    window.chatFixture.interruption = 'truncated';
  });
  await send(page, reply);
  await expect(root.locator('.ai-reply').last()).toHaveText(reply);
  await expect(create).toHaveCount(0);
  await page.evaluate(() => {
    window.chatFixture.interruption = undefined;
  });
  const unsafe = reply.replace('fill:#f96', 'fill:url(external)');
  await send(page, unsafe);
  await expect(root.locator('.ai-reply').last()).toHaveText(unsafe);
  await expect(create).toHaveCount(0);
  await send(page, reply + '\n```');
  await expect(root.locator('.ai-document summary')).toContainText('Topologie');
  await button(root, 'Cancel').click();
  await send(page, reply);
  await root.locator('.ai-document summary').click();
  const preview = JSON.parse(
    await root.locator('.ai-document pre').innerText(),
  );
  expect(preview.shapes).toContainEqual(
    expect.objectContaining({
      text: 'Router',
      style: expect.objectContaining({
        fill: '#ff9966',
        stroke: '#333333',
        strokeWidth: 2,
      }),
    }),
  );
  expect(preview.shapes).toContainEqual(
    expect.objectContaining({ text: 'WLAN Client 3' }),
  );
  expect(await saved()).toBe(1);
  await create.click();
  await expect(root).toContainText('“Heimnetzwerk” is open.');
  await expect.poll(saved).toBe(2);
  const canvas = page.locator('.interactive-canvas');
  // The canvas only renders visible objects. Fit the full network before
  // counting the devices in a narrow viewport with the chat still open.
  await activateOfficeMenu(page, 'View', 'Fit content');
  await expect(canvas.locator('[data-node-id]')).toHaveCount(9);
  await expect(canvas.locator('[data-connection-id]')).toHaveCount(8);
  await tab(page, 'Editor').click();
  await page.locator('.source-toolbar select').selectOption('koxora');
  const code = page.getByRole('textbox', { name: 'Page code' });
  const network = JSON.parse(await code.inputValue());
  expect(
    network.shapes.map((shape: { text: string }) => shape.text).sort(),
  ).toEqual([
    'Desktop 1',
    'Desktop 2',
    'Desktop 3',
    'Desktop 4',
    'Desktop 5',
    'Router',
    'WLAN Client 1',
    'WLAN Client 2',
    'WLAN Client 3',
  ]);
  expect(network.connections).toHaveLength(8);
});

test('full project access refreshes the page index and applies validated edits as one undoable change', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const revoke = button(root, 'Revoke project access');
  await grantProjectAccess(root);
  await send(page, proposal);
  await expect(revoke).toBeVisible();
  expect(await page.evaluate(() => window.chatFixture.records.size)).toBe(1);
  await button(root, 'Create and open project').click();
  await expect(root).toContainText('“Release” is open.');
  await expect(tab(page, 'Goals')).toBeVisible();
  await expect(revoke).toHaveCount(0);
  await send(page, 'New project');
  expect(
    await page.evaluate(() => window.chatFixture.requests[1].workspace),
  ).toBeNull();

  await grantProjectAccess(root);
  await root
    .locator('.ai-file-picker')
    .setInputFiles(textFile('note.txt', 'Once'));
  await expect(root.locator('.ai-files')).toContainText('note.txt');
  await send(
    page,
    actions(
      { op: 'renamePage', page: 'p2', title: 'Milestones' },
      { op: 'renamePage', page: 'p3', title: 'Systems' },
    ),
  );
  await expect(root.locator('.ai-turn').last()).toContainText(
    'Changes applied.',
  );
  await expect(button(root, 'Apply to this project')).toHaveCount(0);
  await expect(tab(page, 'Milestones')).toBeVisible();
  await expect(revoke).toBeVisible();
  await send(page, actions({ op: 'tool', name: 'workspace' }));
  await expect(
    root.locator('.ai-turn').last().getByRole('button'),
  ).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await activateOfficeMenu(page, 'Edit', 'Undo');
  await expect(tab(page, 'Goals')).toBeVisible();
  await send(
    page,
    actions(
      { op: 'renamePage', page: 'p2', title: 'Partial edit' },
      { op: 'renamePage', page: 'p4', title: 'Other project' },
    ),
  );
  await expect(root.getByRole('alert')).toContainText('Nothing was changed');
  await expect(tab(page, 'Goals')).toBeVisible();
  const requests = await page.evaluate(() => window.chatFixture.requests);
  const pages = (index: number) =>
    JSON.parse(requests[index].workspace as string).pages;
  expect(pages(2)).toMatchObject([
    { title: 'Steps', project: 'Release', document: 'Plans', active: true },
    { title: 'Goals', project: 'Release', document: 'Plans', overview: true },
    { title: 'Graph', document: 'Infrastructure', overview: true },
  ]);
  expect(pages(3)).toMatchObject([
    { title: 'Steps' },
    { title: 'Milestones' },
    { title: 'Systems' },
  ]);
  expect(pages(4)).toEqual(pages(2));
  expect(requests[2].files).toHaveLength(1);
  expect(requests[3]).not.toHaveProperty('files');
});

test('all-project access can create the first project and a follow-up can rename it', async ({
  page,
}) => {
  await desktop(page, false, true);
  await enable(page, false);
  await button(page, 'AI chat').click();
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  await send(page, proposal);
  await expect(root).toContainText('“Release” is open.');
  await expect(button(root, 'Revoke project access')).toContainText('(1)');
  await send(
    page,
    actions({ op: 'renameProject', page: 'p1', title: 'Preview' }),
  );
  await expect(root.locator('.ai-turn').last()).toContainText(
    'Changes applied.',
  );
  await send(
    page,
    actions({ op: 'renameProject', page: 'p1', title: 'Preview' }),
  );
  await expect(root.locator('.ai-turn').last()).toContainText('already match');
  await activateOfficeMenu(page, 'Edit', 'Undo');
  await expect(
    page.getByRole('textbox', { name: 'Project name', exact: true }),
  ).toHaveValue('Release');
});

async function twoProjectSession(page: Page, mode: 'all' | 'selected') {
  await page.setViewportSize({ width: 1440, height: 940 });
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const [original] = await page.evaluate(() => [...window.chatFixture.records]);
  if (mode === 'all') await grantProjectAccess(root, mode);
  await send(page, proposal);
  if (mode === 'selected')
    await button(root, 'Create and open project').click();
  await expect(root).toContainText('“Release” is open.');
  await expect(button(root, 'Create and open project')).toHaveCount(0);
  const saved = await page.evaluate(() => [...window.chatFixture.records]);
  expect(saved).toHaveLength(2);
  expect(saved[0]).toEqual(original);
  await tab(page, 'Goals').click();
  await expect(tab(page, 'Goals')).toHaveAttribute('aria-selected', 'true');
  // The page switch saves the workspace. Wait for it before comparing stored
  // revisions across proposals that must leave the project untouched.
  await expect
    .poll(() =>
      page.evaluate((id) => window.chatFixture.records.get(id), saved[1][0]),
    )
    .not.toBe(saved[1][1]);
  if (mode === 'selected') await grantProjectAccess(root, mode);
  await expect(button(root, 'Revoke project access')).toContainText('(2)');
  await send(page, 'Four pages');
  const workspace = await page.evaluate(
    () => window.chatFixture.requests[1].workspace as string,
  );
  const pages: { project: string; title: string; page: string }[] =
    JSON.parse(workspace).pages;
  expect(pages).toHaveLength(4);
  const active = pages.find(
    (item) => item.project === 'Release' && item.title === 'Goals',
  )!;
  const other = pages.find((item) => item.project !== 'Release')!;
  const steps = pages.find(
    (item) => item.project === 'Release' && item.title === 'Steps',
  )!;
  expect(active).toMatchObject({ active: true, shapes: expect.any(Array) });
  if (mode === 'all') {
    expect(steps).toMatchObject({ overview: true });
    expect(steps).not.toHaveProperty('shapes');
    expect(other).toMatchObject({ overview: true });
  } else {
    expect(steps).toMatchObject({
      shapes: [{ text: 'Plan' }, { text: 'Build' }],
    });
    expect(other).toHaveProperty('shapes');
  }
  return { root, original, active, other, steps, created: saved[1][0] };
}

test('the grant preview expands a named page only for the current request', async ({
  page,
}) => {
  const { root, steps } = await twoProjectSession(page, 'all');
  const input = root.getByLabel('Your message');
  await input.fill('Review “STEPS”');
  await root.locator('.ai-add').click();
  await root.locator('.ai-share summary').click();
  const preview = await root.locator('.ai-share pre').innerText();
  expect(JSON.parse(preview).pages).toContainEqual(
    expect.objectContaining({
      page: steps.page,
      shapes: [
        expect.objectContaining({ text: 'Plan' }),
        expect.objectContaining({ text: 'Build' }),
      ],
      connections: [expect.objectContaining({ from: 'n1', to: 'n2' })],
    }),
  );
  await root.locator('.ai-add').click();
  await button(root, 'Send to Ollama').click();
  await expect(input).toHaveValue('');
  expect(
    await page.evaluate(() => window.chatFixture.requests.at(-1)!.workspace),
  ).toBe(preview);
  await send(page, 'Done');
  const next = await page.evaluate(
    () => window.chatFixture.requests.at(-1)!.workspace as string,
  );
  expect(JSON.parse(next).pages).toContainEqual(steps);
});

test('selecting both projects still requires approval for a separate copy of the inactive project', async ({
  page,
}) => {
  const { root, original, active, other } = await twoProjectSession(
    page,
    'selected',
  );
  await send(
    page,
    actions(
      { op: 'renamePage', page: active.page, title: 'Updated goals' },
      { op: 'renamePage', page: other.page, title: 'For the copy' },
    ),
  );
  await expect(tab(page, 'Updated goals')).toBeVisible();
  const review = root.locator('.ai-review').filter({ hasText: 'For the copy' });
  await expect(button(root, 'Save as a new project copy')).toHaveCount(1);
  expect(await page.evaluate(() => window.chatFixture.records.size)).toBe(2);
  await button(review, 'Save as a new project copy').click();
  await expect(root).toContainText('Project copy saved locally.');
  const saved = await page.evaluate(() => [...window.chatFixture.records]);
  expect(saved).toHaveLength(3);
  expect(saved).toContainEqual(original);
});

test('all-project access opens a new project and saves edits to both originals without a confirmation step', async ({
  page,
}) => {
  const { root, original, active, other, created } = await twoProjectSession(
    page,
    'all',
  );
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await expect(name).toHaveValue('Release');
  const backgroundPages = page.locator(
    `.project-tree [data-project-id="${original[0]}"][data-kind="page"] .tree-name`,
  );
  await expect(backgroundPages).toHaveText([other.title]);
  await send(
    page,
    actions(
      { op: 'renameProject', page: active.page, title: 'Delivery' },
      { op: 'renamePage', page: active.page, title: 'Milestones' },
      { op: 'renameProject', page: other.page, title: 'Archive' },
      { op: 'renamePage', page: other.page, title: 'References' },
    ),
  );
  await expect(root.locator('.ai-turn').last()).toContainText(
    'Saved changes in',
  );
  await expect(root.locator('.ai-review')).toHaveCount(0);
  await expect(name).toHaveValue('Delivery');
  await expect(tab(page, 'Milestones')).toBeVisible();
  await expect(page.locator(`[data-tree-id="${original[0]}"]`)).toHaveText(
    'Archive',
  );
  await expect(backgroundPages).toHaveText(['References']);
  const read = async (id: string) => {
    const raw = await page.evaluate(
      (id) => window.chatFixture.records.get(id)!,
      id,
    );
    return parseProject(JSON.parse(raw).current);
  };
  const delivery = await read(created);
  expect(delivery.manifest.title).toBe('Delivery');
  expect(delivery.documents[0].pages[1].title).toBe('Milestones');
  const archive = await read(original[0]);
  expect(archive.manifest.title).toBe('Archive');
  expect(archive.documents[0].pages[0].title).toBe('References');
  await send(
    page,
    actions({ op: 'newPage', page: other.page, title: 'Notes' }),
  );
  const workspace = await page.evaluate(
    () => window.chatFixture.requests.at(-1)!.workspace as string,
  );
  expect(JSON.parse(workspace).pages).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ project: 'Delivery', title: 'Milestones' }),
      expect.objectContaining({ project: 'Archive', title: 'References' }),
    ]),
  );
  await expect(root.locator('.ai-turn').last()).toContainText(
    'Saved changes in Archive',
  );
  await expect(backgroundPages).toHaveText(['References', 'Notes']);
  await expect(name).toHaveValue('Delivery');
  expect(
    (await read(original[0])).documents[0].pages.map((p) => p.title),
  ).toEqual(['References', 'Notes']);
  expect(await page.evaluate(() => window.chatFixture.records.size)).toBe(2);
  // Only projects created by the model during this grant join it automatically.
  await activateOfficeMenu(page, 'File', 'New project');
  await expect
    .poll(() => page.evaluate(() => window.chatFixture.records.size))
    .toBe(3);
  await openChat(page);
  await expect(button(root, 'Revoke project access')).toContainText('(2)');
  await send(page, 'Review shared pages');
  const shared = await page.evaluate(
    () => window.chatFixture.requests.at(-1)!.workspace as string,
  );
  const pages = JSON.parse(shared).pages as {
    project: string;
    active?: boolean;
  }[];
  expect(pages).toHaveLength(5);
  expect(
    pages.every(
      ({ project, active }) =>
        !active && ['Delivery', 'Archive'].includes(project),
    ),
  ).toBe(true);
});

test('a concurrent inactive project edit prevents the entire automatic batch from being applied', async ({
  page,
}) => {
  const { root, original, active, other } = await twoProjectSession(
    page,
    'all',
  );
  const response = actions(
    { op: 'renamePage', page: active.page, title: 'Wrong goals' },
    { op: 'renamePage', page: other.page, title: 'Stale change' },
  );
  await page.evaluate((response) => {
    window.chatFixture.pause = true;
    window.chatFixture.response = response;
  }, response);
  const prompt = root.getByLabel('Your message');
  await prompt.fill('Rename both pages');
  await button(root, 'Send to Ollama').click();
  await expect
    .poll(() => page.evaluate(() => window.chatFixture.paused.length))
    .toBe(1);
  // Simulate a second window committing a valid revision while the model is running.
  const previous = JSON.parse(original[1]).current;
  const project = await parseProject(previous);
  project.manifest.title = 'Edited elsewhere';
  const current = await serializeProject(project);
  const before = await page.evaluate(
    ({ id, value }) => {
      const fixture = window.chatFixture;
      fixture.records.set(id, value);
      fixture.pause = false;
      fixture.paused[0].release();
      return [...fixture.records];
    },
    { id: original[0], value: JSON.stringify({ current, previous }) },
  );
  await expect(root).toContainText('Unable to apply this proposal');
  await expect(tab(page, 'Goals')).toBeVisible();
  await expect(tab(page, 'Wrong goals')).toHaveCount(0);
  expect(await page.evaluate(() => [...window.chatFixture.records])).toEqual(
    before,
  );
});

async function checkMixedDeletion(page: Page, encode: typeof actions) {
  const { root, active: goals, steps } = await twoProjectSession(page, 'all');
  const records = () => page.evaluate(() => [...window.chatFixture.records]);
  const before = await records();
  await send(
    page,
    encode(
      { op: 'renamePage', page: steps.page, title: 'Schedule' },
      { op: 'deletePage', page: goals.page },
    ),
  );
  const review = root.locator('.ai-review');
  await expect(review).toContainText('Schedule');
  await expect(review).toContainText('Goals');
  await expect(tab(page, 'Steps')).toBeVisible();
  await expect(tab(page, 'Goals')).toBeVisible();
  expect(await records()).toEqual(before);
  await button(review, 'Delete').click();
  await expect(tab(page, 'Schedule')).toBeVisible();
  await expect(tab(page, 'Goals')).toHaveCount(0);
  await activateOfficeMenu(page, 'Edit', 'Undo');
  await expect(tab(page, 'Goals')).toBeVisible();
  await expect(tab(page, 'Steps')).toBeVisible();
  await expect(tab(page, 'Schedule')).toHaveCount(0);
}

test('all-project access holds a mixed deletion until approval and undoes both edits together', async ({
  page,
}) => checkMixedDeletion(page, actions));

test('one XML deletion holds every edit for approval and a single undo restores both pages', async ({
  page,
}) => checkMixedDeletion(page, xmlActions));

test('all-project access asks before moving an inactive project to Trash and then ends the grant', async ({
  page,
}) => {
  const { root, original, other } = await twoProjectSession(page, 'all');
  const records = () => page.evaluate(() => [...window.chatFixture.records]);
  const before = await records();
  await send(page, actions({ op: 'deleteProject', page: other.page }));
  const review = root.locator('.ai-review');
  await expect(review).toContainText(other.project);
  await expect(page.locator('.navigator-trash-entry')).toHaveCount(0);
  expect(await records()).toEqual(before);
  await button(review, 'Delete').click();
  await expect(page.locator('.navigator-trash-entry')).toHaveCount(1);
  await expect(button(root, 'Revoke project access')).toHaveCount(0);
  const after = await records();
  expect(after).toHaveLength(2);
  expect(after[1]).toEqual(before[1]);
  expect(after[0][0]).toBe(original[0]);
  expect(JSON.parse(after[0][1])).toMatchObject({
    deleted: true,
    current: JSON.parse(original[1]).current,
  });
  await send(page, 'No access');
  expect(
    await page.evaluate(() => window.chatFixture.requests.at(-1)!.workspace),
  ).toBeNull();
});

test('all-project access opens the workspace settings for an approved tool without a second click', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  await grantProjectAccess(chat(page), 'all');
  await send(page, actions({ op: 'tool', name: 'workspace' }));
  await expect(page.getByRole('dialog').locator('#layout-pages')).toBeVisible();
});

test('revoking full project access stops a pending edit and changing models clears a fresh grant', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  await button(dialog, 'Load models').click();
  await dialog.getByLabel('Choose a model').selectOption('example:small');
  const panel = dialog.locator('.ai-model-list');
  await dialog.getByRole('tab', { name: /Models in chat/ }).click();
  await button(panel, 'Select all').click();
  await dialog.getByRole('tab', { name: 'Replies and history' }).click();
  await button(dialog, 'Save and enable').click();
  await expect(dialog.locator('.ai-state')).toContainText('example:small');
  await button(dialog, 'Close').click();
  await openChat(page);

  const root = chat(page);
  const revoke = button(root, 'Revoke project access');
  const input = root.getByLabel('Your message');
  await grantProjectAccess(root, 'all');
  await page.evaluate(
    (response) => {
      window.chatFixture.pause = true;
      window.chatFixture.response = response;
    },
    actions({ op: 'renamePage', page: 'p1', title: 'Late edit' }),
  );
  await input.fill('Rename this page');
  await input.press('Enter');
  await expect(button(root, 'Stop request')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.chatFixture.paused.length))
    .toBe(1);
  await revoke.click();
  await expect(stopped(root)).toBeVisible();
  await expect(input).toHaveValue('Rename this page');
  await expect(revoke).toHaveCount(0);
  const { ids, cancellations } = await expectPausedRequests(page, ['ai_chat']);
  expect(cancellations).toEqual([{ requestId: ids[0] }]);
  await page.evaluate(() => {
    window.chatFixture.pause = false;
    window.chatFixture.paused[0].release();
  });
  await send(page, 'No access');
  await expect(root.locator('.ai-turn')).toHaveCount(1);
  await expect(tab(page, 'Late edit')).toHaveCount(0);

  await grantProjectAccess(root);
  const picker = root.getByLabel('Chat model');
  await picker.selectOption('ollama:example:large');
  await expect(picker).toHaveValue('ollama:example:large');
  await expect(revoke).toHaveCount(0);
  await send(page, 'Another model');
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests).toMatchObject([
    { workspace: expect.any(String) },
    { workspace: null },
    { workspace: null, profile: { model: 'example:large' } },
  ]);
});

test('stopping chat preserves the draft and keeps attachments and late replies out of a retry', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  await send(page, 'Earlier reply');
  const root = chat(page);
  const input = root.getByLabel('Your message');
  const history = root.getByLabel('Include recent exchanges');
  const prompt = 'Review the draft';
  await attach(page);
  await history.check();
  await root
    .locator('.ai-file-picker')
    .setInputFiles(textFile('note.txt', 'Private'));
  await expect(root.locator('.ai-files')).toContainText('note.txt');
  await page.evaluate(() => {
    window.chatFixture.pause = true;
  });
  await input.fill(prompt);
  await input.press('Enter');
  await expect(root.locator('time')).toBeVisible();
  await stopRequest(root, 'Send to Ollama');
  await expect(root.locator('time')).toHaveCount(0);
  await expect(root.locator('.ai-turn')).toHaveCount(1);
  await expect(root.locator('.ai-files')).toHaveCount(0);
  await expect(input).toHaveValue(prompt);
  await expect(input).toBeEditable();

  await input.press('Enter');
  await expect(button(root, 'Stop request')).toBeEnabled();
  await expect(stopped(root)).toHaveCount(0);
  const { ids, cancellations } = await expectPausedRequests(page, [
    'ai_chat',
    'ai_chat',
  ]);
  expect(cancellations).toEqual([{ requestId: ids[0] }]);
  await page.evaluate(() => {
    window.chatFixture.response = 'Late reply';
    window.chatFixture.paused[0].release();
  });
  await expect(button(root, 'Stop request')).toBeEnabled();
  await expect(root.locator('time')).toBeVisible();
  await expect(root.locator('.ai-reply')).toHaveText(['Earlier reply']);
  await page.evaluate(() => {
    window.chatFixture.response = 'Fresh reply';
    window.chatFixture.pause = false;
    window.chatFixture.paused[1].release();
  });
  await expect(root.locator('.ai-reply')).toHaveText([
    'Earlier reply',
    'Fresh reply',
  ]);
  await expect(input).toHaveValue('');
  await root.locator('.ai-add').click();
  await history.check();
  await send(page, 'Done');
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests).toHaveLength(4);
  const firstTurn = { prompt: 'Check layout', answer: 'Earlier reply' };
  expect(requests[1]).toMatchObject({
    prompt,
    workspace: expect.any(String),
    files: [{ name: 'note.txt', mime: 'text/plain', data: 'Private' }],
    history: [firstTurn],
  });
  expect(requests[1]).not.toHaveProperty('requestId');
  expect(requests[2]).not.toHaveProperty('files');
  expect(requests[2]).toMatchObject({
    prompt,
    workspace: null,
    source: null,
    history: [],
  });
  expect(requests[3].history).toEqual([
    firstTurn,
    { prompt, answer: 'Fresh reply' },
  ]);
});

test('stopping a project request with a double-click in the library keeps the draft without resending', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const input = root.getByLabel('Your message');
  await page.evaluate(() => {
    window.chatFixture.pause = true;
  });
  await input.fill('Check the page');
  await input.press('Enter');
  await expect(root.locator('time')).toBeVisible();
  if (!(await page.locator('.project-sidebar').isVisible()))
    await button(page, 'Navigation').click();
  await page.locator('.nav-item').first().click();
  await expect(page.getByLabel('Search local projects')).toBeVisible();
  await button(root, 'Stop request').dblclick();
  await expect(stopped(root)).toBeVisible();
  await expect(button(root, 'Send to Ollama')).toBeEnabled();
  expect(await page.evaluate(() => window.chatFixture.requests)).toHaveLength(
    1,
  );
  const { ids, cancellations } = await expectPausedRequests(page, ['ai_chat']);
  expect(cancellations).toEqual([{ requestId: ids[0] }]);
  await page.evaluate(() => {
    window.chatFixture.networkError = true;
    window.chatFixture.paused[0].release();
  });
  await button(page, 'AI chat').click();
  await button(page, 'Open project').click();
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  await openChat(page);
  await expect(input).toHaveValue('Check the page');
  await expect(root.getByRole('alert')).toHaveCount(0);
  await expect(root.locator('.ai-turn')).toHaveCount(0);
});

test('stopping model discovery and connection tests ignores late results and unlocks settings', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  const manual = dialog.getByLabel('Model ID', { exact: true });
  const load = button(dialog, 'Load models');
  const probe = button(dialog, 'Test connection');
  await manual.fill('example:small');
  await page.evaluate(() => {
    window.chatFixture.pause = true;
  });
  await load.click();
  await expect(probe).toBeDisabled();
  await stopRequest(dialog, 'Load models');
  await probe.click();
  await expect(stopped(dialog)).toHaveCount(0);
  await expect(load).toBeDisabled();
  await page.evaluate(() => window.chatFixture.paused[0].release());
  await expect(load).toBeDisabled();
  await stopRequest(dialog, 'Test connection');
  const { ids, cancellations } = await expectPausedRequests(page, [
    'ai_models',
    'ai_test',
  ]);
  expect(cancellations).toEqual(ids.map((requestId) => ({ requestId })));
  await page.evaluate(() => {
    window.chatFixture.pause = false;
    window.chatFixture.paused[1].release();
  });
  await expect(manual).toHaveValue('example:small');
  await expect(dialog.getByText('The selected model replied.')).toHaveCount(0);
  await expect(stopped(dialog)).toBeVisible();
  await load.click();
  await expect(dialog.getByLabel('Choose a model')).toHaveValue(
    'example:small',
  );
  await expect(stopped(dialog)).toHaveCount(0);
  await probe.click();
  await expect(dialog.getByText('The selected model replied.')).toBeVisible();
  await button(dialog, 'Close').click();
  await expect(dialog).toHaveCount(0);
});

test('the library previews selected files and sends only the retained file once without creating a project', async ({
  page,
}) => {
  await desktop(page, false, true);
  const dialog = await settings(page);
  await dialog.getByLabel('Model ID', { exact: true }).fill('local-test');
  await dialog.getByLabel('Include recent exchanges by default').check();
  await button(dialog, 'Save and enable').click();
  await button(dialog, 'Close').click();
  await button(page, 'AI chat').click();
  const root = chat(page);
  const choosing = page.waitForEvent('filechooser');
  await button(root, 'Attach files').click();
  const chooser = await choosing;
  expect(chooser.isMultiple()).toBe(true);
  const data = 'Café → Library\nSecond floor';
  await chooser.setFiles([
    textFile('plan.txt', data),
    textFile('draft.txt', 'Keep local'),
  ]);
  const files = root.locator('.ai-files');
  await expect(files).toHaveAccessibleName(
    'Files for Ollama · http://127.0.0.1:11434',
  );
  await expect(files).not.toContainText('http://127.0.0.1:11434');
  await expect(root.locator('.ai-send')).toHaveAttribute(
    'title',
    /127\.0\.0\.1/,
  );
  const plan = files.locator('details').filter({ hasText: 'plan.txt' });
  await expect(plan.locator('summary')).toHaveCSS('list-style-type', 'none');
  await plan.locator('summary').press('Enter');
  await expect(plan.locator('pre')).toHaveText(data);
  await button(files, 'Remove draft.txt').click();
  await expect(files).not.toContainText('draft.txt');
  expect(await page.evaluate(() => window.chatFixture.requests)).toEqual([]);
  await send(page, 'OK');
  await expect(files.locator('summary')).toHaveCount(0);
  const sent = root.locator('.ai-turn').first().locator('.ai-sent-files');
  await expect(sent.getByRole('listitem')).toHaveText(['plan.txt']);
  await expect(root.locator('.ai-transcript')).not.toContainText('Café');
  await send(page, 'OK');
  await expect(sent.getByRole('listitem')).toHaveText(['plan.txt']);
  await expect(
    root.locator('.ai-turn').last().locator('.ai-sent-files'),
  ).toHaveCount(0);
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests[0].files).toEqual([
    { name: 'plan.txt', mime: 'text/plain', data },
  ]);
  expect(requests[1]).not.toHaveProperty('files');
  expect(requests[1].history).toEqual([
    { prompt: 'Check layout', answer: 'OK' },
  ]);
  expect(await page.evaluate(() => window.chatFixture.records.size)).toBe(0);
});

// A one-page PDF with an empty resources dictionary and no external content.
const pdfFile = {
  name: 'blank.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from(
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n' +
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 12 12] /Resources <<>> >>\nendobj\n' +
      'xref\n0 4\n0000000000 65535 f\r\n0000000009 00000 n\r\n' +
      '0000000058 00000 n\r\n0000000115 00000 n\r\n' +
      'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n200\n%%EOF\n',
  ),
};

test('PDF support is provider-specific and files never follow a provider change or a failed request', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  for (const name of [
    'OpenAI',
    'Anthropic · Claude',
    'OpenAI compatible',
    'Ollama',
  ]) {
    await button(dialog, name).click();
    if (name === 'OpenAI' || name === 'Anthropic · Claude')
      await dialog.getByLabel('API key').fill('temporary-test-value');
    await dialog.getByLabel('Model ID', { exact: true }).fill('fixture');
    await button(dialog, 'Save and enable').click();
  }
  await button(dialog, 'Close').click();
  await openChat(page);
  const root = chat(page);
  const picker = root.locator('.ai-file-picker');
  const names = root.locator('.ai-files .ai-file');
  const model = root.getByLabel('Chat model');
  async function switchTo(provider: string) {
    const id = provider + ':fixture';
    await model.selectOption(id);
    await expect(model).toHaveValue(id);
    await expect(model).toBeEnabled();
  }
  for (const provider of ['ollama', 'compatible']) {
    await switchTo(provider);
    await picker.setInputFiles([textFile('valid.txt', 'Keep local'), pdfFile]);
    await expect(root.getByRole('alert')).toContainText(
      'PDF attachments require OpenAI or Anthropic',
    );
    await expect(names).toHaveCount(0);
  }
  await switchTo('anthropic');
  await picker.setInputFiles(pdfFile);
  await expect(names).toContainText('blank.pdf');
  await switchTo('openai');
  await expect(names).toHaveCount(0);
  await picker.setInputFiles(pdfFile);
  await expect(names).toContainText('blank.pdf');
  await page.evaluate(() => {
    window.chatFixture.networkError = true;
  });
  const input = root.getByLabel('Your message');
  await input.fill('Review the page');
  await input.press('Enter');
  await expect(root.getByRole('alert')).toBeVisible();
  await expect(names).toHaveCount(0);
  await expect(input).toHaveValue('Review the page');
  await page.evaluate(() => {
    window.chatFixture.networkError = false;
  });
  await input.press('Enter');
  await expect(root.locator('.ai-turn').last()).toContainText('OK');
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests).toHaveLength(2);
  expect(requests[0].files).toEqual([
    {
      name: pdfFile.name,
      mime: pdfFile.mimeType,
      data: pdfFile.buffer.toString('base64'),
    },
  ]);
  expect(requests[1]).not.toHaveProperty('files');
  await switchTo('anthropic');
  await expect(names).toHaveCount(0);
});

test('automatic history budgets text files and stays off when retrying a failed image request', async ({
  page,
}) => {
  await desktop(page);
  const dialog = await settings(page);
  await dialog.getByLabel('Model ID', { exact: true }).fill('local-test');
  // With 5120 tokens left, two 2 KiB answers fit until the 2 KiB file is added.
  await dialog.getByLabel('Context window (tokens)').fill('12288');
  await dialog.getByLabel('History length').selectOption('auto');
  await dialog.getByLabel('Include recent exchanges by default').check();
  await button(dialog, 'Save and enable').click();
  await button(dialog, 'Close').click();
  await openChat(page);
  await send(page, 'A'.repeat(2048));
  const latest = 'B'.repeat(2048);
  await send(page, latest);
  const root = chat(page);
  const picker = root.locator('.ai-file-picker');
  const names = root.locator('.ai-files .ai-file');
  const data = 'C'.repeat(2048);
  await picker.setInputFiles(textFile('notes.txt', data));
  await expect(names).toContainText('notes.txt');
  await send(page, 'OK');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await picker.setInputFiles({
    name: 'pixel.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(names).toContainText('pixel.png');
  await page.evaluate(() => {
    window.chatFixture.networkError = true;
  });
  const input = root.getByLabel('Your message');
  await input.fill('Describe this image');
  await input.press('Enter');
  await expect(root.getByRole('alert')).toContainText('Cannot reach');
  await expect(names).toHaveCount(0);
  await expect(input).toHaveValue('Describe this image');
  await page.evaluate(() => {
    window.chatFixture.networkError = false;
  });
  // The missing image frees space but cannot expand consent for this draft.
  await input.press('Enter');
  await expect(root.locator('.ai-reply')).toHaveCount(4);
  await send(page, 'OK');
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests[2].files).toEqual([
    { name: 'notes.txt', mime: 'text/plain', data },
  ]);
  expect(requests[2].history).toEqual([
    { prompt: 'Check layout', answer: latest },
  ]);
  expect(requests[3].files).toEqual([
    { name: 'pixel.png', mime: 'image/png', data: png },
  ]);
  expect(requests[3].history).toEqual([]);
  expect(requests[4]).not.toHaveProperty('files');
  expect(requests[4]).toMatchObject({
    prompt: 'Describe this image',
    history: [],
  });
  expect(requests[5].history).toHaveLength(4);
});

const pageTool = [
  '<tool_call>',
  '<function=tool>',
  '<parameter=action>',
  'newPage',
  '</parameter>',
  '<parameter=title>',
  'Firmennetzwerk',
  '</parameter>',
  '</function>',
  '</tool_call>',
].join('\n');

test('full access applies XML edits across projects and opens an allowed tool', async ({
  page,
}) => {
  const { root, active, other, original } = await twoProjectSession(
    page,
    'all',
  );
  await send(
    page,
    xmlActions({ op: 'renamePage', page: active.page, title: 'Network' }) +
      '\n' +
      xmlActions({ op: 'renamePage', page: other.page, title: 'Archive' }),
  );
  await expect(root.locator('.ai-turn').last()).toContainText(
    'Saved changes in',
  );
  await expect(root.locator('.ai-review')).toHaveCount(0);
  await expect(tab(page, 'Network')).toBeVisible();
  await expect(
    page.locator(
      `.project-tree [data-project-id="${original[0]}"][data-kind="page"] .tree-name`,
    ),
  ).toHaveText('Archive');
  await send(page, xmlActions({ op: 'tool', name: 'workspace' }));
  await expect(page.getByRole('dialog').locator('#layout-pages')).toBeVisible();
});

test('incomplete or out-of-scope XML batches never apply their valid first edit', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  const records = () => page.evaluate(() => [...window.chatFixture.records]);
  const before = await records();
  const first = { op: 'renamePage', page: 'p1', title: 'Never apply' };
  const second = { op: 'newPage', page: 'p1', title: 'Extra' };
  await page.evaluate(
    (response) => {
      window.chatFixture.response = response;
    },
    xmlActions(first, second).slice(0, -1),
  );
  const input = root.getByLabel('Your message');
  await input.fill('Update the pages');
  await input.press('Enter');
  await expect(root.getByRole('alert')).toContainText('unsupported tool call');
  await expect(input).toHaveValue('Update the pages');
  await expect(tab(page, 'Never apply')).toHaveCount(0);
  await send(page, xmlActions(first, { ...second, page: 'p99' }));
  await expect(root.getByRole('alert')).toContainText('Nothing was changed');
  await expect(root.locator('.ai-review')).toHaveCount(0);
  await expect(tab(page, 'Never apply')).toHaveCount(0);
  expect(await records()).toEqual(before);
});

test('XML creates a project and appends a native diagram from JSON parameters', async ({
  page,
}) => {
  await desktop(page, false, true);
  await enable(page, false);
  await button(page, 'AI chat').click();
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  await send(
    page,
    xmlActions({
      op: 'createProject',
      title: 'Office',
      documents: [
        {
          title: 'IT',
          pages: [{ title: 'Notes', format: 'md', text: '# Equipment' }],
        },
      ],
    }),
  );
  await expect(root).toContainText('“Office” is open.');
  await expect(tab(page, 'Notes')).toBeVisible();
  await send(
    page,
    xmlActions({
      op: 'diagram',
      page: 'p1',
      title: 'Network',
      format: 'json',
      ...nativeNetwork(),
    }),
  );
  await expect(tab(page, 'Network')).toBeVisible();
  await expect(root.locator('.ai-review')).toHaveCount(0);
  await tab(page, 'Network').click();
  await expect(tab(page, 'Network')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    3,
  );
  await expect(
    page.locator('.interactive-canvas [data-connection-id]'),
  ).toHaveCount(2);
});

test('unsupported tool calls preserve the request and let the user check access before retrying', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const input = root.getByLabel('Your message');
  const request =
    'Create a blank page called “Company network” in this project.';
  await page.evaluate(() => {
    window.chatFixture.response =
      '<tool_call>\n<function=tool>\n<parameter=action>\nworkspace\n</parameter>\n</function>\n</tool_call>';
  });
  await input.fill(request);
  await input.press('Enter');
  await expect(root.getByRole('alert')).toContainText('unsupported tool call');
  await expect(input).toHaveValue(request);
  await expect(root.locator('.ai-turn')).toHaveCount(0);
  await button(root, 'Project access').click();
  const access = root.getByLabel('Project access', { exact: true });
  await expect(access).toHaveValue('manual');
  await access.selectOption('current');
  await button(root, 'Grant access').click();
  await expect(input).toHaveValue(request);
  await page.evaluate(
    (reply) => {
      window.chatFixture.response = reply;
    },
    xmlActions({ op: 'tool', name: 'unknown' }),
  );
  await input.press('Enter');
  await expect(root.getByRole('alert')).toContainText('unsupported tool call');
  await expect(input).toHaveValue(request);
  await expect(root.locator('.ai-turn')).toHaveCount(0);
  await page.evaluate(
    (reply) => {
      window.chatFixture.response = reply;
    },
    actions({ op: 'newPage', page: 'p1', title: 'Company network' }),
  );
  await input.press('Enter');
  await expect(tab(page, 'Company network')).toBeVisible();
  await expect(root.getByRole('alert')).toHaveCount(0);
  const requests = await page.evaluate(() => window.chatFixture.requests);
  expect(requests).toHaveLength(3);
  expect(requests[0]).toMatchObject({ prompt: request, workspace: null });
  for (const retry of requests.slice(1))
    expect(retry).toMatchObject({
      prompt: request,
      workspace: expect.any(String),
      history: [],
    });
});

test('interrupted edits stay read-only with full access and can be revised without sending', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const input = root.getByLabel('Your message');
  await grantProjectAccess(root, 'all');
  const reply = actions({ op: 'newPage', page: 'p1', title: 'Never apply' });
  const cases = [
    ['incomplete', 'did not confirm a complete reply'],
    ['contextLimit', 'context window is full'],
    ['reasoningLimit', 'Reasoning used most'],
    ['truncated', 'reached the token limit'],
  ] as const;
  for (const [reason, message] of cases) {
    await page.evaluate((reason) => {
      window.chatFixture.interruption = reason;
    }, reason);
    await send(page, reply);
    const turn = root.locator('.ai-turn').last();
    await expect(turn).toContainText(message);
    await expect(turn.locator('.ai-reply')).toHaveText(reply);
    await expect(tab(page, 'Never apply')).toHaveCount(0);
    await expect(root.locator('.ai-review')).toHaveCount(0);
  }
  await button(root, 'Edit request').click();
  await expect(input).toHaveValue('Check layout');
  await expect(input).toBeFocused();
  await expect(button(root, 'Edit request')).toHaveCount(0);
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(
    cases.length,
  );
  await root.locator('.ai-add').click();
  await expect(root.locator('.ai-memory-preview pre')).toHaveCount(0);
});

test('provider and connection errors preserve the draft while retries leave files and project data behind', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  await attach(page);
  const root = chat(page);
  const input = root.getByLabel('Your message');
  const alert = root.getByRole('alert');
  await root
    .locator('.ai-file-picker')
    .setInputFiles(textFile('note.txt', 'Private'));
  await expect(root.locator('.ai-files')).toContainText('note.txt');
  await page.evaluate(() => {
    window.chatFixture.failures = [
      { code: 'notFound', status: 404, message: 'Local model is unavailable' },
      { code: 'timeout', status: null, message: null },
      { code: 'network', status: null, message: null },
      { code: 'truncated', status: null, message: null },
      { code: 'reasoningLimit', status: null, message: null },
      { code: 'incomplete', status: null, message: null },
      { code: 'contextLimit', status: 400, message: null },
      { code: 'refused', status: null, message: null },
      { code: 'emptyReply', status: null, message: null },
    ];
  });
  const prompt = 'Review the draft';
  await input.fill(prompt);
  await input.press('Enter');
  await expect(alert).toContainText('HTTP 404');
  await expect(alert).toContainText('Local model is unavailable');
  await expect(root.locator('.ai-files')).toHaveCount(0);
  await expect(input).toHaveValue(prompt);
  for (const reason of [
    'did not respond in time',
    'Cannot reach the AI server',
    'reached the token limit',
    'Reasoning used most',
    'did not confirm a complete reply',
    'context window is full',
    'provider declined',
    'returned no visible text',
  ]) {
    await input.press('Enter');
    await expect(alert).toContainText(reason);
    await expect(alert).not.toContainText('HTTP 404');
    await expect(input).toHaveValue(prompt);
  }
  await input.press('Enter');
  await expect(root.locator('.ai-reply')).toHaveText('OK');
  await expect(alert).toHaveCount(0);
  const [first, ...retries] = await page.evaluate(
    () => window.chatFixture.requests,
  );
  expect(first.files).toHaveLength(1);
  expect(first.workspace).toEqual(expect.any(String));
  expect(retries).toHaveLength(9);
  for (const retry of retries) {
    expect(retry).not.toHaveProperty('files');
    expect(retry).toMatchObject({
      prompt,
      workspace: null,
      source: null,
      history: [],
    });
  }
});

test('full project access never executes an example inside several JSON blocks', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root);
  const edit = actions({ op: 'renamePage', page: 'p1', title: 'Example only' });
  const block = ['```json', edit, '```'].join('\n');
  const reply = [' ```json', '{}', ' ```', 'Example only:', block].join('\n');
  await send(page, reply);
  await expect(root.locator('.ai-reply').last()).toHaveText(reply);
  await expect(tab(page, 'Example only')).toHaveCount(0);
  await expect(root.locator('.ai-review')).toHaveCount(0);
  await send(page, block);
  await expect(tab(page, 'Example only')).toBeVisible();
});

test('selected project access excludes other projects and keeps partial or invalid replies readable without edits', async ({
  page,
}) => {
  await desktop(page);
  await activateOfficeMenu(page, 'File', 'New project');
  await enable(page);
  const root = chat(page);
  await root.locator('.ai-add').click();
  await root
    .getByLabel('Project access', { exact: true })
    .selectOption('selected');
  const projects = root.locator('.ai-access input[type=checkbox]');
  await expect(projects).toHaveCount(2);
  await projects.first().check();
  await button(root, 'Grant access').click();
  const invalid = actions({
    op: 'renamePage',
    page: 'p2',
    title: 'Not available',
  });
  await send(page, invalid);
  await expect(root.locator('.ai-reply').last()).toHaveText(invalid);
  await expect(root.getByRole('alert')).toContainText('Nothing was changed');
  const workspace = await page.evaluate(
    () => window.chatFixture.requests[0].workspace as string,
  );
  expect(JSON.parse(workspace).pages).toHaveLength(1);
  await button(root, 'Revoke project access').click();
  await grantProjectAccess(root);
  await page.evaluate(() => {
    window.chatFixture.interruption = 'truncated';
  });
  const partial = actions({
    op: 'renamePage',
    page: 'p1',
    title: 'Never apply',
  });
  await send(page, partial);
  await expect(root.locator('.ai-reply').last()).toHaveText(partial);
  await expect(root.locator('.ai-turn').last()).toContainText('token limit');
  await expect(tab(page, 'Never apply')).toHaveCount(0);
  await expect(root.locator('.ai-review')).toHaveCount(0);
  await page.evaluate(() => {
    window.chatFixture.interruption = undefined;
  });
  const story = ['A story', '```', 'Once', '```', '```', 'The end', '```'].join(
    '\n',
  );
  await send(page, story);
  await expect(root.locator('.ai-reply').last()).toHaveText(story);
  await expect(root.locator('.ai-turn').last().getByRole('alert')).toHaveCount(
    0,
  );
});

test('enabling AI respects hidden tabs and the project toolbar can reveal chat', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.layout.v1',
      JSON.stringify({ chat: 'hidden', editor: 'right' }),
    ),
  );
  await desktop(page);
  const quick = button(page.locator('.office-quickbar'), 'AI chat');
  await expect(quick).toHaveCount(0);
  await enable(page, false);
  const inspector = page.locator('.inspector-tabs');
  await expect(quick).toBeVisible();
  await expect(tab(page, 'AI chat')).toHaveCount(0);
  await quick.click();
  await expect(tab(page, 'AI chat')).toHaveAttribute('aria-selected', 'true');
  await expect(chat(page).getByLabel('Your message')).toBeVisible();
  await inspector.evaluate((element) => {
    element.style.maxWidth = '175px';
    element.style.setProperty('--ui-scale', '1.5');
  });
  await expect
    .poll(() => inspector.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
  const dialog = await settings(page);
  await button(dialog, 'Turn off AI').click();
  await button(dialog, 'Close').click();
  await expect(quick).toHaveCount(0);
  await expect(tab(page, 'AI chat')).toHaveCount(0);
  expect(await page.evaluate(() => window.chatFixture.requests)).toEqual([]);
});

test('a blank page tool needs a shared active document and a complete response', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const input = root.getByLabel('Your message');
  const request = 'Create a blank page called “Firmennetzwerk”.';
  await page.evaluate((reply) => {
    window.chatFixture.response = reply;
  }, pageTool);
  await input.fill(request);
  await input.press('Enter');
  await expect(root.getByRole('alert')).toContainText('share the active page');
  await expect(input).toHaveValue(request);
  await grantProjectAccess(root, 'all');
  await page.evaluate(() => {
    window.chatFixture.interruption = 'incomplete';
  });
  await input.press('Enter');
  await expect(root.getByRole('alert')).toContainText('did not confirm');
  await expect(root.locator('.ai-review')).toHaveCount(0);
  await expect(input).toHaveValue(request);
  await page.evaluate(() => {
    window.chatFixture.interruption = undefined;
  });
  await input.press('Enter');
  const review = root.locator('.ai-review');
  await expect(review).toContainText('Firmennetzwerk');
  await expect(root).not.toContainText('<tool_call>');
  await expect(tab(page, 'Firmennetzwerk')).toHaveCount(0);
  await button(review, 'Apply to this project').click();
  await expect(tab(page, 'Firmennetzwerk')).toHaveCount(1);
  await root.locator('.ai-add').click();
  await expect(root.locator('.ai-memory-preview pre')).toHaveCount(0);
});

test('a blank page with no target requires review even with all-project access', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  const title = 'Company network';
  await send(page, actions({ op: 'newPage', title }));
  const review = root.locator('.ai-review');
  await expect(review).toContainText(title);
  await expect(tab(page, title)).toHaveCount(0);
  await button(review, 'Apply to this project').click();
  await expect(tab(page, title)).toHaveCount(1);
  await activateOfficeMenu(page, 'Edit', 'Undo');
  await expect(tab(page, title)).toHaveCount(0);
});

test('all-project access reviews a repaired native page exactly once and preserves the original on undo', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  const title = 'Network overview';
  const reply =
    actions(
      { op: 'newPage', title },
      {
        op: 'diagram',
        title,
        format: 'json',
        layers: [{ id: 'base', title: 'Content' }],
        shapes: [
          {
            id: 'router',
            layer: 'base',
            kind: 'isometric-router',
            x: 0,
            y: 0,
            width: 140,
            height: 110,
            text: 'Router',
            style: { labelPosition: 'below' },
          },
        ],
        connections: [],
      },
    ).replace('"style":{', '"style={') + ']}';
  await send(page, reply);
  const review = root.locator('.ai-review');
  await expect(review.locator('summary')).toHaveCount(1);
  await expect(review).toContainText(title);
  await expect(tab(page, title)).toHaveCount(0);
  await button(review, 'Apply to this project').click();
  await expect(tab(page, title)).toHaveCount(1);
  await expect(review).toContainText('Changes applied.');
  await activateOfficeMenu(page, 'Edit', 'Undo');
  await expect(tab(page, title)).toHaveCount(0);
  await expect(root.locator('[role="alert"]')).toHaveCount(0);
});

test('a stream shows prose as it arrives, then reports routing and timing without mutating history', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const input = root.getByLabel('Your message');
  await page.evaluate(() => {
    Object.assign(window.chatFixture, {
      pause: true,
      response: 'Two devices.',
      reportedModel: 'example/actual:free',
    });
  });
  await input.fill('What is in this network?');
  await input.press('Enter');
  await expect(button(root, 'Stop request')).toBeEnabled();
  await page.evaluate(() => window.chatFixture.streams[0]('Two '));
  await expect(root.locator('.ai-preview')).toHaveText('Two');
  await page.evaluate(() => window.chatFixture.streams[0]('devices.'));
  await expect(root.locator('.ai-preview')).toHaveText('Two devices.');
  await expect(root.locator('.ai-preview')).toHaveCSS('padding-left', '0px');
  const previewStyle = await root.locator('.ai-preview').evaluate((reply) => {
    const style = getComputedStyle(reply);
    return {
      background: style.backgroundColor,
      margin: style.marginInlineStart,
    };
  });
  await expect(root.getByRole('status')).toContainText('Receiving reply');
  await page.evaluate(() => window.chatFixture.paused[0].release());
  await expect(root.locator('.ai-preview')).toHaveCount(0);
  await expect(root.locator('.ai-reply')).toHaveText('Two devices.');
  await expect(root.locator('.ai-reply')).toHaveCSS(
    'background-color',
    previewStyle.background,
  );
  await expect(root.locator('.ai-reply')).toHaveCSS(
    'margin-inline-start',
    previewStyle.margin,
  );
  const stats = root.locator('.ai-stats');
  for (const label of ['example/actual:free', 'First output', 'Total time'])
    await expect(stats).toContainText(label);
  await root.locator('.ai-add').click();
  await root.getByLabel('Include recent exchanges').check();
  await page.evaluate(() => {
    window.chatFixture.pause = false;
  });
  await send(page, 'Done.');
  expect(
    await page.evaluate(() => window.chatFixture.requests[1].history),
  ).toEqual([{ prompt: 'What is in this network?', answer: 'Two devices.' }]);
});

test('native calls wait for a complete result and discard late stream events after Stop', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page),
    input = root.getByLabel('Your message');
  await grantProjectAccess(root, 'all');
  const response = actions({
    op: 'renamePage',
    page: 'p1',
    title: 'Office network',
  });
  await page.evaluate((response) => {
    Object.assign(window.chatFixture, {
      response,
      nativeCall: true,
      pause: true,
    });
  }, response);
  await input.fill('Rename this page');
  await input.press('Enter');
  await expect(button(root, 'Stop request')).toBeEnabled();
  await page.evaluate(() =>
    window.chatFixture.streams[0](window.chatFixture.response),
  );
  await expect(root.getByRole('status')).toContainText('Receiving reply');
  await expect(root).not.toContainText('renamePage');
  await expect(tab(page, 'Office network')).toHaveCount(0);
  await stopRequest(root, 'Send to Ollama');
  await input.press('Enter');
  await expect(button(root, 'Stop request')).toBeEnabled();
  await page.evaluate(() => {
    const fixture = window.chatFixture;
    fixture.streams[0]('Late reply');
    fixture.paused[0].release();
    fixture.streams[1]('');
  });
  await expect(root.getByRole('status')).toContainText('Receiving reply');
  await expect(root).not.toContainText('Late reply');
  await expect(tab(page, 'Office network')).toHaveCount(0);
  await page.evaluate(() => window.chatFixture.paused[1].release());
  await expect(tab(page, 'Office network')).toBeVisible();
  await expect(root.locator('.ai-turn')).toHaveCount(1);
  await expect(root).not.toContainText('renamePage');
  await expect(root.locator('.ai-stats')).toContainText('First output');
});

test('a provider deadline stays distinct from a network or local timeout', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page),
    input = root.getByLabel('Your message');
  await page.evaluate(() => {
    window.chatFixture.failures = [
      {
        code: 'providerTimeout',
        status: 408,
        message: 'Timeout after 180 seconds',
      },
      { code: 'connectTimeout', status: null, message: null },
      { code: 'timeout', status: null, message: null },
    ];
  });
  await input.fill('Add a switch');
  for (const message of [
    'HTTP 408 · The provider timed out',
    'Connection timed out',
    'Check the reply timeout',
  ]) {
    await input.press('Enter');
    await expect(root.getByRole('alert')).toContainText(message);
    await expect(root.getByRole('alert')).toContainText('Total time');
    await expect(input).toHaveValue('Add a switch');
  }
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(3);
  await expect(root.locator('.ai-turn')).toHaveCount(0);
});

test('a malformed stream keeps the draft, hides raw diagnostics and never applies a tool', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const input = root.getByLabel('Your message');
  await page.evaluate(() => {
    window.chatFixture.pause = true;
    window.chatFixture.failures = [
      { code: 'streamFormat', status: null, message: 'private payload' },
    ];
  });
  await input.fill('Add a page');
  await input.press('Enter');
  await expect(button(root, 'Stop request')).toBeEnabled();
  await page.evaluate(() => {
    const fixture = window.chatFixture;
    fixture.streams[0]('{"actions":[{"op":"newPage","title":"Late page"}]}');
    fixture.paused[0].release();
  });
  await expect(root.getByRole('alert')).toContainText(
    'Studio could not read the response stream',
  );
  await expect(root).not.toContainText('private payload');
  await expect(root).not.toContainText('Late page');
  await expect(tab(page, 'Late page')).toHaveCount(0);
  await expect(input).toHaveValue('Add a page');
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(1);
});

test('on a broken stream the preview remains readable but cannot be applied or shared', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page),
    input = root.getByLabel('Your message');
  await page.evaluate(() => {
    window.chatFixture.pause = true;
  });
  await input.fill('My question');
  await input.press('Enter');
  await expect(button(root, 'Stop request')).toBeEnabled();
  await page.evaluate(() => {
    window.chatFixture.streams[0]('An unfinished sentence');
    window.chatFixture.networkError = true;
    window.chatFixture.paused[0].release();
  });
  await expect(root.getByRole('alert')).toContainText('Cannot reach');
  await expect(root.locator('.ai-reply')).toHaveText('An unfinished sentence');
  await expect(root.locator('.ai-reply')).toHaveCSS('padding-left', '0px');
  await expect(input).toHaveValue('My question');
  await expect(root.locator('.ai-review')).toHaveCount(0);
  await page.evaluate(() => {
    window.chatFixture.pause = false;
    window.chatFixture.networkError = false;
  });
  await send(page, 'New answer');
  await expect(root.locator('.ai-reply')).toHaveText('New answer');
  expect(
    await page.evaluate(() => window.chatFixture.requests[1].history),
  ).toEqual([]);
});

test('recover a reviewed desktop batch locally and preserve any later project edit', async ({
  page,
}, info) => {
  const { active, other, root, original } = await twoProjectSession(
    page,
    'all',
  );
  await send(
    page,
    actions(
      { op: 'renamePage', page: active.page, title: 'Edited campus' },
      { op: 'renamePage', page: other.page, title: 'Other edit' },
    ),
  );
  await expect(root.locator('.ai-turn').last()).toContainText(
    'Saved changes in',
  );
  const id = original[0];
  const later = await page.evaluate(
    (key) => window.chatFixture.records.get(key)!,
    id,
  );
  const record = JSON.parse(later),
    project = await parseProject(record.current);
  project.manifest.title = 'Manual revision';
  const token = JSON.stringify({
    ...record,
    previous: record.current,
    current: await serializeProject(project),
  });
  await page.evaluate(
    ({ key, value }) => {
      window.chatFixture.records.set(key, value);
    },
    { key: id, value: token },
  );
  await activateOfficeMenu(page, 'File', 'Recover AI changes');
  const dialog = page.getByRole('dialog', { name: 'Recover AI changes' });
  await expect(dialog.getByText(/Manual revision/)).toBeVisible();
  await expect(dialog).toContainText('Changed or unavailable');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('ai-recovery.png') });
  await button(dialog, 'Recover previous save (1)').click();
  await expect(dialog).toHaveCount(0);
  await expect(tab(page, 'Goals')).toBeVisible();
  expect(
    await page.evaluate((key) => window.chatFixture.records.get(key), id),
  ).toBe(token);
  await expect(button(root, 'Revoke project access')).toHaveCount(0);
});
test('stop a native batch from outside the frozen canvas while its first file is pending', async ({
  page,
}) => {
  const { active, other, root } = await twoProjectSession(page, 'all');
  const before = await page.evaluate(() => [...window.chatFixture.records]);
  await page.evaluate(
    (response) => {
      window.chatFixture.waitForWrite = true;
      window.chatFixture.response = response;
    },
    actions(
      { op: 'renamePage', page: active.page, title: 'New' },
      { op: 'renamePage', page: other.page, title: 'Other' },
    ),
  );
  await root.getByLabel('Your message').fill('Change the page titles');
  await button(root, 'Send to Ollama').click();
  const dialog = page.getByRole('dialog', { name: 'Saving on this device…' });
  await expect(dialog).toContainText('Saving project 1 of 2');
  await button(dialog, 'Stop request').click();
  await page.evaluate(() => window.chatFixture.paused.shift()!.release());
  await expect(dialog).toHaveCount(0);
  await expect(root).toContainText('Request stopped.');
  expect(await page.evaluate(() => [...window.chatFixture.records])).toEqual(
    before,
  );
  await expect(tab(page, 'Goals')).toBeVisible();
});

async function stepPlan(page: Page, prompt: string) {
  const root = chat(page);
  await root.getByLabel('Your message').fill(prompt);
  await root.locator('.ai-add').click();
  await button(root, 'Plan steps').click();
}
test('edit and reorder a local step list offline without sending or changing the drawing', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  const snapshot = () => page.evaluate(() => [...window.chatFixture.records]);
  const before = await snapshot();
  await page.context().setOffline(true);
  await stepPlan(page, '1. Draw switches\n2. Label ports\n3. Add a router');
  const draft = root.getByLabel('Your message');
  await draft.fill('Draw two switches');
  const edit = button(root, 'Edit steps');
  const dialog = page.getByRole('dialog', { name: 'Edit steps' });
  const row = (n: number) => dialog.getByLabel('Step ' + n, { exact: true });
  const apply = button(dialog, 'Apply changes');
  await edit.press('Enter');
  await expect(row(1)).toHaveValue('Draw two switches');
  await row(2).fill('Discard this');
  await row(2).press('Escape');
  await expect(edit).toBeFocused();
  await expect(draft).toHaveValue('Draw two switches');
  await edit.click();
  await expect(row(2)).toHaveValue('Label ports');
  await button(dialog, 'Move up · Step 3').press('Enter');
  await expect(row(2)).toBeFocused();
  await button(dialog, 'Move down · Step 1').click();
  await expect(row(1)).toHaveValue('Add a router');
  await expect(row(2)).toHaveValue('Draw two switches');
  await button(dialog, 'Remove · Step 3').click();
  await expect(button(dialog, 'Remove · Step 2')).toBeDisabled();
  await button(dialog, 'Add step (2/8)').click();
  await expect(row(3)).toBeFocused();
  await expect(apply).toBeDisabled();
  await row(3).fill('Move n1');
  await expect(row(3)).toHaveAccessibleDescription(/temporary reference/);
  await row(3).fill('DRAW  TWO SWITCHES');
  await expect(row(3)).toHaveAccessibleDescription(/already appears/);
  await expect(apply).toBeDisabled();
  await row(3).fill('Connect the switches');
  await apply.click();
  await expect(draft).toHaveValue('Add a router');
  await expect(root.locator('.ai-steps li')).toHaveText([
    'Add a router',
    'Draw two switches',
    'Connect the switches',
  ]);
  expect(await snapshot()).toEqual(before);
  expect(await page.evaluate(() => window.chatFixture.requests)).toEqual([]);
});
test('plan a vocational school without project data, run each edit once and resume a failed step', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  await page.evaluate(() => {
    window.chatFixture.timings = [];
  });
  const steps = ['Add a school router', 'Label it School', 'Add a switch'];
  const insert = (kind: string, text: string, y: number) =>
    actions({ op: 'shape', kind, page: 'p1', id: 's1', text, x: 40, y });
  await page.evaluate(
    (replies) => {
      window.chatFixture.replies = replies;
    },
    [
      JSON.stringify({ steps }),
      insert('isometric-router', 'Network', 40),
      '<tool_call><function=koxora>',
    ],
  );
  await stepPlan(page, 'Build my vocational school network');
  const run = button(root, 'Run remaining steps');
  await expect(run).toBeEnabled();
  const plan = await page.evaluate(() => window.chatFixture.requests);
  expect(plan).toHaveLength(1);
  expect(plan[0]).toMatchObject({
    planning: true,
    workspace: null,
    source: null,
    history: [],
  });
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('ai-plan.png') });
  await run.click();
  await expect(root.locator('.ai-steps')).toContainText('1 / 3');
  await expect(root.getByRole('alert')).toBeVisible();
  await expect(root.getByLabel('Your message')).toHaveValue(steps[1]);
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    1,
  );
  const calls = () => page.evaluate(() => window.chatFixture.requests);
  expect((await calls()).map((r) => r.prompt)).toEqual([
    'Build my vocational school network',
    steps[0],
    steps[1],
  ]);
  expect((await calls())[2].workspace).toContain('Network');
  await page.evaluate(
    (replies) => {
      window.chatFixture.replies = replies;
    },
    [
      actions({ op: 'label', page: 'p1', id: 'n1', text: 'School' }),
      insert('isometric-switch', 'Core', 290),
    ],
  );
  await root.getByLabel('Your message').fill('ADD  a school router');
  await run.click();
  await expect(root.getByRole('alert')).toContainText('distinct steps');
  expect(await calls()).toHaveLength(3);
  await button(root, 'Edit steps').click();
  const editor = page.getByRole('dialog', { name: 'Edit steps' });
  await expect(editor.getByRole('textbox')).toHaveCount(2);
  await expect(editor.locator('.ai-step-fixed')).toContainText(steps[0]);
  await expect(button(editor, 'Move up · Step 2')).toBeDisabled();
  await expect(button(editor, 'Apply changes')).toBeDisabled();
  await editor
    .getByLabel('Step 2', { exact: true })
    .fill('Rename the router to School');
  await editor
    .getByLabel('Step 3', { exact: true })
    .fill('Add the core switch');
  await button(editor, 'Apply changes').click();
  await expect(root.locator('.ai-steps')).toContainText('1 / 3');
  expect(await calls()).toHaveLength(3);
  await run.click();
  await expect(root.locator('.ai-steps')).toContainText('3 / 3');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    2,
  );
  const result = await calls();
  expect(result.slice(3).map((r) => r.prompt)).toEqual([
    'Rename the router to School',
    'Add the core switch',
  ]);
  expect(result[4].workspace).toContain('School');
  expect(result.every((r) => JSON.stringify(r.history) === '[]')).toBe(true);
  await recordTimings(page, 'school', 5);
  await root.locator('.ai-add').click();
  await root.getByLabel('Include recent exchanges').check();
  await send(page, 'OK', 'Check my drawing');
  expect((await calls())[5].history).toEqual([]);
});
test('a local step list spends no planning request and stops before deletion or stale continuation', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  await stepPlan(
    page,
    '1. Add a router\n2. Remove the router\n3. Rename the page',
  );
  await expect(button(root, 'Run remaining steps')).toBeVisible();
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(0);
  await page.evaluate(
    (replies) => {
      window.chatFixture.replies = replies;
    },
    [
      actions({
        op: 'shape',
        kind: 'isometric-router',
        page: 'p1',
        id: 's1',
        text: 'Core',
        x: 0,
        y: 0,
      }),
      actions({ op: 'deleteShape', id: 'n1', page: 'p1' }),
    ],
  );
  await button(root, 'Run remaining steps').click();
  await expect(root.locator('.ai-review')).toContainText(
    'Review this proposal',
  );
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    1,
  );
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(2);
  await expect(button(root, 'Edit steps')).toHaveCount(0);
  await button(root, 'Continue after review').click();
  await expect(root.locator('.ai-steps li').nth(1)).toHaveText(
    'Manual review · Remove the router',
  );
  await button(root, 'Edit steps').click();
  const editor = page.getByRole('dialog', { name: 'Edit steps' });
  await expect(button(editor, 'Remove · Step 3')).toBeDisabled();
  await editor
    .getByLabel('Step 3', { exact: true })
    .fill('Rename the network page');
  await button(editor, 'Apply changes').click();
  await page.evaluate(() => {
    const [[key, value]] = [...window.chatFixture.records];
    window.chatFixture.records.set(key, value + ' ');
  });
  await button(root, 'Run remaining steps').click();
  await expect(root.getByRole('alert')).toBeVisible();
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(2);
});
async function reviewNameStep(page: Page) {
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  await page.evaluate(
    (replies) => {
      window.chatFixture.replies = replies;
    },
    [
      [
        'Example:',
        '```json',
        actions({ op: 'renamePage', page: 'p1', title: 'Campus' }),
        '```',
      ].join('\n'),
      'Check the title before continuing.',
      actions({ op: 'renamePage', page: 'p1', title: 'Unexpected' }),
    ],
  );
  await stepPlan(
    page,
    '1. Name the page Campus\n2. Check title\n3. Label floors',
  );
  const run = button(root, 'Run remaining steps');
  const next = button(root, 'Continue after review');
  await run.click();
  await expect(root.locator('.ai-review')).toContainText('Campus');
  await button(root.locator('.ai-review'), 'Apply to this project').click();
  return { root, run, next };
}
test('a library step waits for the reviewed save before sending the new project context', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  if (!(await page.locator('.project-sidebar').isVisible()))
    await button(page, 'Navigation').click();
  await page.locator('.nav-item').first().click();
  await expect(page.getByLabel('Search local projects')).toBeVisible();
  await page.evaluate(() => {
    window.chatFixture.waitForWrite = true;
  });
  const { root, run, next } = await reviewNameStep(page);
  await expect
    .poll(() => page.evaluate(() => window.chatFixture.paused[0]?.command))
    .toBe('project_write');
  await expect(next).toBeHidden();
  await expect(run).toBeHidden();
  await expect(button(root, 'Send to Ollama')).toBeDisabled();
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(1);
  await page.evaluate(() => window.chatFixture.paused.shift()?.release());
  await next.click();
  await run.click();
  await expect(root.locator('.ai-reply').last()).toHaveText(
    'Check the title before continuing.',
  );
  const calls = await page.evaluate(() => window.chatFixture.requests);
  expect(calls).toHaveLength(2);
  expect(calls[1].workspace).toContain('Campus');
});
test('a reviewed step carries its own saved revision forward and detects a later user edit', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const { root, run, next } = await reviewNameStep(page);
  await expect(tab(page, 'Campus')).toBeVisible();
  await next.click();
  await run.click();
  await expect(root.locator('.ai-reply').last()).toHaveText(
    'Check the title before continuing.',
  );
  await activateOfficeMenu(page, 'Edit', 'Undo');
  await expect(tab(page, 'Campus')).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await next.click();
  await run.click();
  await expect(root.getByRole('alert')).toBeVisible();
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(2);
  await expect(tab(page, 'Unexpected')).toHaveCount(0);
});
test('planning rejects an action response without changing the open project or repeating a paid request', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  await page.evaluate(
    (text) => {
      window.chatFixture.response = text;
    },
    actions({ op: 'newPage', page: 'p1', title: 'Unrequested' }),
  );
  await stepPlan(page, 'Design two buildings');
  await expect(root.getByRole('alert')).toContainText('usable list');
  await expect(root.getByLabel('Your message')).toHaveValue(
    'Design two buildings',
  );
  await expect(tab(page, 'Unrequested')).toHaveCount(0);
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(1);
});

async function recordTimings(page: Page, name: string, count: number) {
  const first = await page.evaluate(() => window.chatFixture.timings);
  expect(first).toHaveLength(count);
  if (process.env.KOXORA_CAPTURE)
    console.log(
      JSON.stringify({ name, first, input: 400 * count, output: 112 * count }),
    );
}

test('stop a step during revision checks before contacting the provider', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  await stepPlan(page, '1. Add a router\n2. Add a switch');
  await expect(button(root, 'Run remaining steps')).toBeEnabled();
  await page.evaluate(() => {
    window.chatFixture.waitForRead = true;
  });
  await button(root, 'Run remaining steps').click();
  await expect
    .poll(() => page.evaluate(() => window.chatFixture.paused[0]?.command))
    .toBe('project_read');
  await button(root, 'Stop request').click();
  await page.evaluate(() => window.chatFixture.paused.shift()?.release());
  await expect(stopped(root)).toHaveText('Request stopped.');
  expect(await page.evaluate(() => window.chatFixture.requests.length)).toBe(0);
  await expect(root.getByLabel('Your message')).toHaveValue('Add a router');
});
test('a two-building follow-up adds one access point per floor and pauses on a quoted no-op', async ({
  page,
}) => {
  await desktop(page);
  await enable(page);
  const root = chat(page);
  await grantProjectAccess(root, 'all');
  const locations = ['West', 'East'].flatMap((building) =>
    [1, 2, 3].map((floor) => ({ building, floor })),
  );
  const insert = (kind: string, prefix: string) =>
    actions(
      ...locations.map(({ building, floor }, i) => ({
        op: 'shape',
        kind,
        page: 'p1',
        id: 's' + (i + 1),
        text: prefix + ' ' + building + ' ' + floor,
        x: (building === 'West' ? 40 : 520) + (prefix === 'AP' ? 200 : 0),
        y: 40 + 180 * (floor - 1),
      })),
    );
  await page.evaluate(
    (replies) => {
      window.chatFixture.replies = replies;
      window.chatFixture.timings = [];
    },
    [
      insert('isometric-switch', 'Switch'),
      insert('isometric-access-point', 'AP'),
      'Example:\n```json\n' +
        actions({ op: 'label', page: 'p1', id: 'n1', text: 'Switch West 1' }) +
        '\n```',
      actions({ op: 'label', page: 'p1', id: 'n1', text: 'Should not run' }),
    ],
  );
  await stepPlan(
    page,
    '1. Draw switches on three floors in West and East\n2. Add one access point per floor\n3. Check labels\n4. Improve labels',
  );
  await button(root, 'Run remaining steps').click();
  await expect(button(root, 'Continue after review')).toBeVisible();
  await expect(root.locator('.ai-steps')).toContainText('2 / 4');
  await expect(root).toContainText(
    'The proposed values already match the project.',
  );
  const calls = await page.evaluate(() => window.chatFixture.requests);
  expect(calls).toHaveLength(3);
  for (const { building, floor } of locations) {
    const name = building + ' ' + floor;
    expect(calls[1].workspace).toContain('Switch ' + name);
    expect(calls[2].workspace).toContain('AP ' + name);
  }
  // The viewport can cull off-screen shapes. Check the persisted model.
  const raw = await page.evaluate(
    () => [...window.chatFixture.records.values()][0],
  );
  const saved = await parseProject(JSON.parse(raw).current);
  expect(saved.documents[0].pages[0].nodes).toHaveLength(12);
  await recordTimings(page, 'campus', 3);
});
