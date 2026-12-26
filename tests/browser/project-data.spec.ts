import { expect, test, type Locator, type Page } from './download-test';
import { readFileSync } from 'node:fs';
import { importProject } from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';

function messagesFor(locale: 'en' | 'de'): Record<string, string> {
  return JSON.parse(
    readFileSync(`packages/i18n/src/locales/${locale}.json`, 'utf8'),
  );
}

function saved(page: Page, messages: Record<string, string>) {
  return expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );
}

async function openData(page: Page, messages: Record<string, string>) {
  await activateOfficeMenu(
    page,
    messages['office.menu.data'],
    messages['data.menu'],
  );
  const dialog = page.getByRole('dialog', {
    name: messages['data.title'],
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function exportArchive(page: Page, messages: Record<string, string>) {
  await saved(page, messages);
  const pending = page.waitForEvent('download');
  await activateOfficeMenu(
    page,
    messages['office.menu.file'],
    messages['export.download'],
  );
  const bytes = readFileSync((await (await pending).path())!);
  const project = await importProject(new Uint8Array(bytes));
  await saved(page, messages);
  return { bytes, project };
}

test('CSV import infers types, preserves overridden source text and round-trips project data', async ({
  page,
  browser,
  baseURL,
}) => {
  const messages = messagesFor('en');
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const dialog = await openData(page, messages);
  const data = [
    '\ufeffID;Amount;Raw amount;Active;Day;Note',
    '001;12,50;12,50;true;2026-01-02;"Überblick\nneeds; review"',
    '002;-4,25;-4,25;false;2026-01-03;"quote ""inside"""',
  ].join('\r\n');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    dialog
      .getByRole('button', { name: messages['data.chooseFile'], exact: true })
      .click(),
  ]);
  await chooser.setFiles({
    name: 'transactions.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(data),
  });
  const rawAmount = dialog.getByRole('combobox', {
    name: messages['data.columnType'].replace('{name}', 'Raw amount'),
    exact: true,
  });
  await expect(rawAmount).toHaveValue('number');
  await rawAmount.selectOption('string');
  const datasetName = 'Reviewed transactions';
  await dialog
    .getByRole('textbox', { name: messages['data.name'], exact: true })
    .fill(datasetName);
  await dialog
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await expect(
    dialog.getByRole('cell', { name: '001', exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  expect((await exportArchive(page, messages)).project.datasets).toEqual([]);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');
  const archive = await exportArchive(page, messages);
  expect(archive.project.datasets).toHaveLength(1);
  const [dataset] = archive.project.datasets;
  expect(dataset.title).toBe(datasetName);
  expect(dataset.fields.map(({ name, type }) => [name, type])).toEqual([
    ['ID', 'string'],
    ['Amount', 'number'],
    ['Raw amount', 'string'],
    ['Active', 'boolean'],
    ['Day', 'date'],
    ['Note', 'string'],
  ]);
  expect(
    dataset.rows.map((row) => dataset.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['001', 12.5, '12,50', true, '2026-01-02', 'Überblick\nneeds; review'],
    ['002', -4.25, '-4,25', false, '2026-01-03', 'quote "inside"'],
  ]);

  const context = await browser.newContext({ baseURL });
  try {
    const fresh = await context.newPage();
    await fresh.goto('/');
    await activateOfficeMenu(
      fresh,
      messages['office.menu.file'],
      messages['office.menu.import'],
      messages['office.menu.projectFile'],
    );
    await fresh
      .getByRole('dialog')
      .getByLabel(messages['project.import'], { exact: true })
      .setInputFiles({
        name: 'data.koxora',
        mimeType: 'application/zip',
        buffer: archive.bytes,
      });
    await saved(fresh, messages);
    const recovered = await openData(fresh, messages);
    const activeDataset = recovered.getByRole('combobox', {
      name: messages['data.selected'],
      exact: true,
    });
    await expect(activeDataset.locator('option:checked')).toHaveText(
      datasetName,
    );
    await expect(
      recovered.getByRole('cell', { name: '12,50', exact: true }),
    ).toBeVisible();
    await recovered
      .getByRole('button', { name: messages['data.remove'], exact: true })
      .click();
    await expect(activeDataset.locator('option:checked')).toHaveText(
      datasetName,
    );
    await recovered
      .getByRole('button', {
        name: messages['data.confirmRemove'],
        exact: true,
      })
      .click();
    await recovered
      .getByRole('button', { name: messages['office.close'], exact: true })
      .click();
    expect((await exportArchive(fresh, messages)).project.datasets).toEqual([]);
  } finally {
    await context.close();
  }
});

test('JSON import maps a nested record array into a typed dataset with selected columns', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const dialog = await openData(page, messages);
  const file = dialog.getByLabel(messages['data.importFile'], { exact: true });
  const importButton = dialog.getByRole('button', {
    name: messages['data.import'],
    exact: true,
  });
  await file.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"payload": ]'),
  });
  await expect(dialog.getByRole('alert')).toHaveText(
    messages['data.error.jsonSyntax'],
  );
  await expect(importButton.and(dialog.locator(':enabled'))).toHaveCount(0);

  for (const suffix of ['jsonl', 'NDJSON']) {
    await file.setInputFiles({
      name: 'orders.' + suffix,
      mimeType: 'application/x-ndjson',
      buffer: Buffer.from('{"name":"Köln"}\r\n{"name":"Berlin"}'),
    });
    await expect(dialog.getByRole('cell', { name: 'Köln' })).toBeVisible();
    await expect(importButton).toBeEnabled();
  }
  await file.setInputFiles({
    name: 'orders.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        payload: {
          drafts: [{ id: 'Pending' }],
          orders: [
            {
              id: '0012',
              customer: { region: 'München', total: 12.5 },
              active: true,
              note: '',
              omit: 'Internal only',
            },
            {
              id: '0007',
              customer: { region: 'Berlin' },
              active: false,
              omit: 'Also internal',
            },
          ],
        },
      }),
    ),
  });
  const path = dialog.getByRole('combobox', {
    name: messages['data.jsonPath'],
    exact: true,
  });
  await expect(path.getByRole('option')).toHaveCount(2);
  await path.selectOption('/payload/drafts');
  await expect(dialog.getByRole('cell', { name: 'Pending' })).toBeVisible();
  await path.selectOption('/payload/orders');
  const columns = dialog.getByRole('group', {
    name: messages['data.jsonColumns'],
    exact: true,
  });
  const omit = columns.getByRole('checkbox', { name: 'omit', exact: true });
  await expect(omit).toBeChecked();
  await omit.uncheck();
  await expect(dialog.getByRole('cell', { name: 'München' })).toBeVisible();
  await expect(dialog.getByRole('cell', { name: 'Internal only' })).toHaveCount(
    0,
  );
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await importButton.click();
  await expect(dialog.getByRole('cell', { name: '0012' })).toBeVisible();
  await dialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  expect((await exportArchive(page, messages)).project.datasets).toEqual([]);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');

  const { project } = await exportArchive(page, messages);
  expect(project.datasets).toHaveLength(1);
  const [dataset] = project.datasets;
  expect(dataset.title).toBe('orders');
  expect(dataset.source).toMatchObject({
    format: 'json',
    path: '/payload/orders',
  });
  expect(
    dataset.fields.map(({ name, type, nullable }) => [name, type, nullable]),
  ).toEqual([
    ['id', 'string', false],
    ['customer.region', 'string', false],
    ['customer.total', 'number', true],
    ['active', 'boolean', false],
    ['note', 'string', true],
  ]);
  expect(
    dataset.rows.map((row) => dataset.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['0012', 'München', 12.5, true, ''],
    ['0007', 'Berlin', null, false, null],
  ]);
});

test('pasted TSV reuses the typed preview and edits cannot commit a stale preview', async ({
  page,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de' }),
    ),
  );
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const dialog = await openData(page, messages);
  const paste = dialog.getByRole('button', {
    name: messages['data.pasteTable'],
    exact: true,
  });
  const text = dialog.getByRole('textbox', {
    name: messages['data.pastedText'],
    exact: true,
  });
  const preview = dialog.getByRole('button', {
    name: messages['data.previewPastedTable'],
    exact: true,
  });
  const importButton = dialog.getByRole('button', {
    name: messages['data.import'],
    exact: true,
  });
  const table = [
    'Kennung\tAnzahl\tNotiz',
    '0012\t2\t"Erste Zeile\nzweite ""Zeile"""',
    '0007\t-4\t"Berlin\tMitte"',
  ].join('\n');

  await paste.click();
  // Fill the same plain-text field used for native paste without clipboard permissions.
  await text.fill(table);
  await preview.click();
  await expect(dialog.getByRole('cell', { name: '-4' })).toBeVisible();
  await expect(importButton).toBeEnabled();
  await text.fill('Geänderter Entwurf');
  await expect(importButton.and(dialog.locator(':enabled'))).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await openData(page, messages);
  await expect(
    dialog.getByRole('combobox', {
      name: messages['data.selected'],
      exact: true,
    }),
  ).toHaveCount(0);
  await paste.click();
  await expect(text).toHaveValue('');
  await text.fill(table);
  await preview.click();
  await importButton.click();
  await expect(dialog.getByRole('cell', { name: '0007' })).toBeVisible();
  await dialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  const { project } = await exportArchive(page, messages);
  expect(project.datasets).toHaveLength(1);
  const [dataset] = project.datasets;
  expect(dataset.title).toBe(messages['data.pastedTable']);
  expect(dataset.source).toMatchObject({ format: 'tsv', header: true });
  expect(dataset.fields.map(({ name, type }) => [name, type])).toEqual([
    ['Kennung', 'string'],
    ['Anzahl', 'number'],
    ['Notiz', 'string'],
  ]);
  expect(
    dataset.rows.map((row) => dataset.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['0012', 2, 'Erste Zeile\nzweite "Zeile"'],
    ['0007', -4, 'Berlin\tMitte'],
  ]);
});

test('filters, groups and sorts a saved dataset into an independent portable result', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const data = await openData(page, messages);
  await data
    .getByLabel(messages['data.importFile'], { exact: true })
    .setInputFiles({
      name: 'transactions.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        [
          'Region,Units',
          'North,4',
          'South,8',
          'North,2',
          'West,1',
          'South,3',
        ].join('\n'),
      ),
    });
  await data
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await expect(
    data.getByRole('cell', { name: 'West', exact: true }),
  ).toBeVisible();

  const transformAction = data.getByRole('button', {
    name: messages['data.transform.action'],
    exact: true,
  });
  await transformAction.click();
  const transform = page.getByRole('dialog', {
    name: messages['data.transform.title'],
    exact: true,
  });
  const control = (key: string) =>
    transform.getByRole('combobox', {
      name: messages[`data.transform.${key}`],
      exact: true,
    });
  const sumHeader = messages['data.transform.result.sum'].replace(
    '{name}',
    'Units',
  );
  const filterValue = transform.getByLabel(messages['data.transform.value'], {
    exact: true,
  });
  const save = transform.getByRole('button', {
    name: messages['data.transform.save'],
    exact: true,
  });
  const datasetSelect = data.getByRole('combobox', {
    name: messages['data.selected'],
    exact: true,
  });
  async function filterUnits(minimum: string) {
    await control('filterField').selectOption({ label: 'Units' });
    await control('operator').selectOption('atLeast');
    await filterValue.fill(minimum);
  }

  await filterUnits('99');
  await expect(save).toBeDisabled();
  await expect(transform.getByRole('cell')).toHaveCount(0);
  await expect(transform.getByRole('alert')).toHaveText(
    messages['data.transform.error.empty'],
  );
  await transform
    .getByRole('button', { name: messages['project.cancel'], exact: true })
    .click();
  await expect(datasetSelect.getByRole('option')).toHaveText(['transactions']);

  await transformAction.click();
  await transform
    .getByRole('textbox', { name: messages['data.name'], exact: true })
    .fill('Region totals');
  await filterUnits('3');
  await control('groupField').selectOption({ label: 'Region' });
  await control('operation').selectOption('sum');
  await control('valueField').selectOption({ label: 'Units' });
  await control('sortColumn').selectOption({ label: sumHeader });
  await control('direction').selectOption('desc');

  const result = transform.getByRole('table', {
    name: messages['data.preview'],
    exact: true,
  });
  await expect(result.getByRole('columnheader')).toContainText([
    'Region',
    sumHeader,
  ]);
  const groupedCells = ['South', '11', 'North', '4'];
  await expect(result.getByRole('cell')).toHaveText(groupedCells);
  await save.click();
  await expect(datasetSelect.locator('option:checked')).toHaveText(
    'Region totals',
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  const beforeRedo = (await exportArchive(page, messages)).project.datasets;
  expect(beforeRedo.map(({ title }) => title)).toEqual(['transactions']);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');

  const { project } = await exportArchive(page, messages);
  expect(project.datasets).toHaveLength(2);
  const [source, derived] = project.datasets;
  expect(source).toEqual(beforeRedo[0]);
  expect(
    source.rows.map((row) => source.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['North', 4],
    ['South', 8],
    ['North', 2],
    ['West', 1],
    ['South', 3],
  ]);
  expect(derived.title).toBe('Region totals');
  expect(derived.id).not.toBe(source.id);
  expect(derived.fields.map(({ name, type }) => [name, type])).toEqual([
    ['Region', 'string'],
    [sumHeader, 'number'],
  ]);
  expect(
    new Set([...source.fields, ...derived.fields].map(({ id }) => id)).size,
  ).toBe(4);
  expect(
    derived.rows.map((row) => derived.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['South', 11],
    ['North', 4],
  ]);
  expect(derived.source).toMatchObject({
    format: 'derived',
    version: 1,
    sourceDatasetId: source.id,
    recipe: {
      filter: { fieldId: source.fields[1].id, operator: 'atLeast', value: '3' },
      group: {
        fieldId: source.fields[0].id,
        operation: 'sum',
        valueFieldId: source.fields[1].id,
      },
      sort: { direction: 'desc' },
    },
  });

  await openData(page, messages);
  await datasetSelect.selectOption({ label: derived.title });
  await data
    .getByRole('button', {
      name: messages['data.transform.rerun'],
      exact: true,
    })
    .click();
  await expect(control('operation')).toHaveValue('sum');
  await expect(control('direction')).toHaveValue('desc');
  await expect(result.getByRole('cell')).toHaveText(groupedCells);
});

test('reopens and reruns ordered calculated columns without replacing the saved dataset', async ({
  page,
  browser,
  baseURL,
}) => {
  // This round trip opens a second browser context and imports the full archive.
  test.setTimeout(60_000);
  const messages = messagesFor('en');
  const label = (key: string) => ({
    name: messages[`data.transform.${key}`],
    exact: true,
  });
  const panelFor = (target: Page) => target.getByRole('dialog', label('title'));
  const calculation = (panel: Locator, number: number) =>
    panel.getByRole('group', {
      name: messages['data.transform.calculationNumber'].replace(
        '{number}',
        String(number),
      ),
      exact: true,
    });
  const results = (panel: Locator) =>
    panel
      .getByRole('table', {
        name: messages['data.preview'],
        exact: true,
      })
      .locator('tbody td:last-child');
  const datasetName = { name: messages['data.name'], exact: true };
  const datasetSelect = { name: messages['data.selected'], exact: true };
  const closeData = { name: messages['office.close'], exact: true };
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const data = await openData(page, messages);
  const inputRows = [
    ['North', 6, 0],
    ['North', 4, 2.5],
    ['South', 3, 2],
    ['West', 5, null],
    ['East', 4, 2],
  ];
  const salesCsv = (rows: typeof inputRows) =>
    Buffer.from(
      ['Region,Units,Price', ...rows.map((row) => row.join(','))].join('\n'),
    );
  await data
    .getByLabel(messages['data.importFile'], { exact: true })
    .setInputFiles({
      name: 'sales.csv',
      mimeType: 'text/csv',
      buffer: salesCsv(inputRows),
    });
  await data
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await data.getByRole('button', label('action')).click();

  const transform = panelFor(page);
  async function addCalculation(number: number, name: string) {
    await transform.getByRole('button', label('addCalculation')).click();
    const group = calculation(transform, number);
    await group.getByRole('textbox', label('columnName')).fill(name);
    return group;
  }

  const gross = await addCalculation(1, 'Gross');
  await gross
    .getByRole('combobox', label('firstOperand'))
    .selectOption({ label: 'Units' });
  await gross
    .getByRole('combobox', label('arithmeticOperation'))
    .selectOption('multiply');
  await gross
    .getByRole('combobox', label('secondOperand'))
    .selectOption({ label: 'Price' });
  await expect(results(transform)).toHaveText(['0', '10', '6', '', '8']);

  const quotient = await addCalculation(2, 'Quotient');
  await quotient
    .getByRole('combobox', label('firstOperand'))
    .selectOption({ label: 'Gross' });
  await quotient
    .getByRole('combobox', label('arithmeticOperation'))
    .selectOption('divide');
  await quotient
    .getByRole('combobox', label('secondOperand'))
    .selectOption('constant');
  await quotient.getByRole('textbox', label('secondConstantValue')).fill('2,5');
  await expect(results(transform)).toHaveText(['0', '4', '2.4', '', '3.2']);

  await quotient
    .getByRole('combobox', label('secondOperand'))
    .selectOption({ label: 'Price' });
  const warning = messages['data.transform.zeroDivisions'].replace(
    '{count}',
    '1',
  );
  await expect(transform.getByText(warning, { exact: true })).toBeVisible();
  await expect(results(transform)).toHaveText(['', '4', '3', '', '4']);

  const adjustment = await addCalculation(3, 'Adjustment');
  await adjustment
    .getByRole('combobox', label('firstOperand'))
    .selectOption('constant');
  await adjustment
    .getByRole('textbox', label('firstConstantValue'))
    .fill('-2,5');
  await adjustment
    .getByRole('combobox', label('arithmeticOperation'))
    .selectOption('subtract');
  await adjustment
    .getByRole('combobox', label('secondOperand'))
    .selectOption({ label: 'Quotient' });
  await expect(
    gross
      .getByRole('combobox', label('firstOperand'))
      .getByRole('option', { name: 'Adjustment', exact: true }),
  ).toHaveCount(0);

  await transform
    .getByRole('combobox', label('filterField'))
    .selectOption({ label: 'Units' });
  await transform
    .getByRole('combobox', label('operator'))
    .selectOption('atLeast');
  await transform.getByRole('textbox', label('value')).fill('4');
  await transform
    .getByRole('combobox', label('sortColumn'))
    .selectOption({ label: 'Adjustment' });
  await transform
    .getByRole('combobox', label('direction'))
    .selectOption('desc');
  await expect(results(transform)).toHaveText(['-6.5', '-6.5', '', '']);

  const derivedTitle = 'Sales adjustments';
  await transform.getByRole('textbox', datasetName).fill(derivedTitle);
  await transform.getByRole('button', label('save')).click();
  await expect(
    data.getByRole('combobox', datasetSelect).locator('option:checked'),
  ).toHaveText(derivedTitle);
  await data.getByRole('button', closeData).click();

  const { bytes, project } = await exportArchive(page, messages);
  expect(project.datasets).toHaveLength(2);
  const [source, derived] = project.datasets;
  const rowsOf = (dataset: (typeof project.datasets)[number]) =>
    dataset.rows.map((row) => dataset.fields.map(({ id }) => row[id]));
  expect(rowsOf(source)).toEqual(inputRows);
  expect(derived.title).toBe(derivedTitle);
  expect(derived.fields.map(({ name, type }) => [name, type])).toEqual([
    ['Region', 'string'],
    ['Units', 'number'],
    ['Price', 'number'],
    ['Gross', 'number'],
    ['Quotient', 'number'],
    ['Adjustment', 'number'],
  ]);
  const snapshot = [
    ['North', 4, 2.5, 10, 4, -6.5],
    ['East', 4, 2, 8, 4, -6.5],
    ['North', 6, 0, 0, null, null],
    ['West', 5, null, null, null, null],
  ];
  expect(rowsOf(derived)).toEqual(snapshot);
  expect(derived.source).toEqual({
    format: 'derived',
    version: 2,
    sourceDatasetId: source.id,
    sourceTitle: 'sales',
    sourceFields: source.fields.slice(1).map(({ id, name, type }) => ({
      id,
      name,
      type,
    })),
    recipe: {
      calculations: [
        {
          key: 'calculated:1',
          name: 'Gross',
          operator: 'multiply',
          left: { kind: 'field', fieldId: source.fields[1].id },
          right: { kind: 'field', fieldId: source.fields[2].id },
        },
        {
          key: 'calculated:2',
          name: 'Quotient',
          operator: 'divide',
          left: { kind: 'field', fieldId: 'calculated:1' },
          right: { kind: 'field', fieldId: source.fields[2].id },
        },
        {
          key: 'calculated:3',
          name: 'Adjustment',
          operator: 'subtract',
          left: { kind: 'constant', value: '-2,5' },
          right: { kind: 'field', fieldId: 'calculated:2' },
        },
      ],
      filter: { fieldId: source.fields[1].id, operator: 'atLeast', value: '4' },
      sort: { column: 'calculated:3', direction: 'desc' },
    },
  });

  const context = await browser.newContext({ baseURL });
  try {
    const fresh = await context.newPage();
    await fresh.goto('/');
    await activateOfficeMenu(
      fresh,
      messages['office.menu.file'],
      messages['office.menu.import'],
      messages['office.menu.projectFile'],
    );
    await fresh
      .getByRole('dialog')
      .getByLabel(messages['project.import'], { exact: true })
      .setInputFiles({
        name: 'sales.koxora',
        mimeType: 'application/zip',
        buffer: bytes,
      });
    await saved(fresh, messages);
    const recovered = await openData(fresh, messages);
    const datasets = recovered.getByRole('combobox', datasetSelect);
    await datasets.selectOption({ label: 'sales' });
    await recovered
      .getByRole('button', { name: messages['data.refresh'], exact: true })
      .click();
    await recovered
      .getByLabel(messages['data.file'], { exact: true })
      .setInputFiles({
        name: 'sales-next-month.csv',
        mimeType: 'text/csv',
        buffer: salesCsv(
          inputRows.map((row, index) => (index === 2 ? ['South', 8, 2] : row)),
        ),
      });
    await recovered
      .getByRole('button', { name: messages['data.refreshApply'], exact: true })
      .click();
    await expect(datasets.locator('option:checked')).toHaveText('sales');

    await datasets.selectOption({ label: derivedTitle });
    await recovered.getByRole('button', label('rerun')).click();
    const rerun = panelFor(fresh);
    await expect(rerun.getByRole('textbox', datasetName)).toHaveValue(
      messages['data.transform.defaultName'].replace('{name}', 'sales'),
    );
    await expect(
      calculation(rerun, 1).getByRole('textbox', label('columnName')),
    ).toHaveValue('Gross');
    await expect(
      calculation(rerun, 2).getByRole('combobox', label('firstOperand')),
    ).toHaveValue('calculated:1');
    await expect(
      calculation(rerun, 3).getByRole('textbox', label('firstConstantValue')),
    ).toHaveValue('-2,5');
    await expect(
      calculation(rerun, 3).getByRole('combobox', label('secondOperand')),
    ).toHaveValue('calculated:2');
    await expect(rerun.getByRole('textbox', label('value'))).toHaveValue('4');
    await expect(rerun.getByRole('combobox', label('sortColumn'))).toHaveValue(
      'calculated:3',
    );
    await expect(results(rerun)).toHaveText(['-6.5', '-6.5', '-10.5', '', '']);

    const rerunTitle = 'Updated sales adjustments';
    await rerun.getByRole('textbox', datasetName).fill(rerunTitle);
    await rerun.getByRole('button', label('save')).click();
    await expect(datasets.getByRole('option')).toHaveText([
      'sales',
      derivedTitle,
      rerunTitle,
    ]);
    await recovered.getByRole('button', closeData).click();

    const { project: updatedProject } = await exportArchive(fresh, messages);
    const [updatedSource, original, copy] = updatedProject.datasets;
    expect(updatedSource.id).toBe(source.id);
    expect(updatedSource.fields).toEqual(source.fields);
    expect(rowsOf(updatedSource)[2]).toEqual(['South', 8, 2]);
    expect(original).toEqual(derived);
    expect(copy.title).toBe(rerunTitle);
    expect(copy.source).toEqual(derived.source);
    expect(rowsOf(copy)).toEqual([
      ...snapshot.slice(0, 2),
      ['South', 8, 2, 16, 8, -10.5],
      ...snapshot.slice(2),
    ]);
    const ids = updatedProject.datasets.flatMap(({ id, fields }) => [
      id,
      ...fields.map((field) => field.id),
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  } finally {
    await context.close();
  }
});

test('previews an arithmetic formula and remaps its saved column references to another dataset', async ({
  page,
}) => {
  const messages = messagesFor('en');
  const label = (key: string) => ({
    name: messages[`data.transform.${key}`],
    exact: true,
  });
  const datasetName = { name: messages['data.name'], exact: true };
  const selectDataset = { name: messages['data.selected'], exact: true };
  const closeData = { name: messages['office.close'], exact: true };
  const originalTitle = 'January sales';
  const resultTitle = 'January totals';
  const targetTitle = 'February sales';
  const copiedTitle = 'February totals';
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);
  const data = await openData(page, messages);
  const datasets = data.getByRole('combobox', selectDataset);
  async function importCsv(title: string, csv: string) {
    await data
      .getByLabel(messages['data.importFile'], { exact: true })
      .setInputFiles({
        name: `${title}.csv`,
        mimeType: 'text/csv',
        buffer: Buffer.from(csv),
      });
    await data
      .getByRole('button', { name: messages['data.import'], exact: true })
      .click();
    await expect(datasets.locator('option:checked')).toHaveText(title);
  }
  await importCsv(
    originalTitle,
    'Units,Price,Discount\n2,10,0.5\n4,2.50,0.5\n3,5,0.25',
  );
  await data.getByRole('button', label('action')).click();
  const transform = page.getByRole('dialog', label('title'));
  await transform.getByRole('button', label('addCalculation')).click();
  await transform.getByRole('textbox', label('columnName')).fill('Line total');
  await transform
    .getByRole('combobox', label('arithmeticOperation'))
    .selectOption('expression');
  const formula = transform.getByRole('textbox', label('formula'));
  const save = transform.getByRole('button', label('save'));
  const results = transform
    .getByRole('table', { name: messages['data.preview'], exact: true })
    .locator('tbody td:last-child');
  await formula.fill('');
  await transform
    .getByRole('combobox', label('insertFormulaColumn'))
    .selectOption({ label: 'Units' });
  await expect(formula).toHaveValue(/^\s*\[Units\]\s*$/);
  await formula.fill('[Units] × (');
  await expect(save).toBeDisabled();
  await expect(
    transform.getByText(messages['data.transform.error.expressionSyntax'], {
      exact: true,
    }),
  ).toBeVisible();
  await formula.fill('[Units] × [Price] × (1,5 − [Discount])');
  await expect(results).toHaveText(['20', '10', '18.75']);
  await transform
    .getByRole('combobox', label('filterField'))
    .selectOption({ label: 'Units' });
  await transform
    .getByRole('combobox', label('operator'))
    .selectOption('atLeast');
  await transform.getByRole('textbox', label('value')).fill('3');
  await transform
    .getByRole('combobox', label('sortColumn'))
    .selectOption({ label: 'Line total' });
  await transform
    .getByRole('combobox', label('direction'))
    .selectOption('desc');
  await expect(results).toHaveText(['18.75', '10']);
  await transform.getByRole('textbox', datasetName).fill(resultTitle);
  await save.click();
  await expect(datasets.locator('option:checked')).toHaveText(resultTitle);
  await data.getByRole('button', closeData).click();
  const { project: before } = await exportArchive(page, messages);
  expect(before.datasets.map(({ title }) => title)).toEqual([
    originalTitle,
    resultTitle,
  ]);
  const [originalSource, priorResult] = before.datasets;
  const expression = (units: string, price: string, discount: string) => [
    { kind: 'field', fieldId: units },
    { kind: 'field', fieldId: price },
    { kind: 'operator', operator: 'multiply' },
    { kind: 'constant', value: '1,5' },
    { kind: 'field', fieldId: discount },
    { kind: 'operator', operator: 'subtract' },
    { kind: 'operator', operator: 'multiply' },
  ];
  const [originalUnits, originalPrice, originalDiscount] =
    originalSource.fields;
  expect(priorResult.source).toMatchObject({
    version: 3,
    sourceDatasetId: originalSource.id,
    recipe: {
      calculations: [
        {
          key: 'calculated:1',
          name: 'Line total',
          expression: expression(
            originalUnits.id,
            originalPrice.id,
            originalDiscount.id,
          ),
        },
      ],
    },
  });

  await openData(page, messages);
  await data
    .getByRole('button', { name: messages['data.newImport'], exact: true })
    .click();
  await importCsv(
    targetTitle,
    'Note,Unit cost,Price,Discount,Units\nrush,4.5,label-A,0.5,4\nbulk,2,label-B,0.25,7\nexcluded,100,label-C,0,1\nmissing,5,label-D,,3',
  );
  await datasets.selectOption({ label: originalTitle });
  await data
    .getByRole('button', { name: messages['data.remove'], exact: true })
    .click();
  await data
    .getByRole('button', {
      name: messages['data.confirmRemove'],
      exact: true,
    })
    .click();
  await expect(datasets.getByRole('option')).toHaveText([
    resultTitle,
    targetTitle,
  ]);
  await datasets.selectOption({ label: resultTitle });
  await data.getByRole('button', label('applyToDataset')).click();

  const mapping = page.getByRole('dialog', label('applyToDataset'));
  const preview = mapping.getByRole('button', label('previewRecipe'));
  await expect(preview).toBeDisabled();
  await mapping
    .getByRole('combobox', label('targetDataset'))
    .selectOption({ label: targetTitle });
  const match = (name: string) =>
    mapping.getByRole('combobox', {
      name: messages['data.transform.mapColumn'].replace('{name}', name),
      exact: true,
    });
  await expect(match('Units').locator('option:checked')).toHaveText('Units');
  await expect(match('Discount').locator('option:checked')).toHaveText(
    'Discount',
  );
  await expect(match('Price')).toHaveValue('');
  await expect(
    match('Price').getByRole('option', { name: 'Price', exact: true }),
  ).toHaveCount(0);
  await expect(preview).toBeDisabled();
  await match('Price').selectOption({ label: 'Unit cost' });
  await preview.click();

  await expect(formula).toHaveValue(/\[Units\].*\[Unit cost\].*\[Discount\]/);
  await expect(results).toHaveText(['18', '17.5', '']);
  await transform.getByRole('textbox', datasetName).fill(copiedTitle);
  await save.click();
  await expect(datasets.locator('option:checked')).toHaveText(copiedTitle);
  await data.getByRole('button', closeData).click();
  const { project: after } = await exportArchive(page, messages);
  expect(after.datasets.map(({ title }) => title)).toEqual([
    resultTitle,
    targetTitle,
    copiedTitle,
  ]);
  const [original, target, copied] = after.datasets;
  expect(original).toEqual(priorResult);
  expect(copied.fields.map(({ name }) => name)).toEqual([
    'Note',
    'Unit cost',
    'Price',
    'Discount',
    'Units',
    'Line total',
  ]);
  expect(
    copied.rows.map((row) => copied.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['rush', 4.5, 'label-A', 0.5, 4, 18],
    ['bulk', 2, 'label-B', 0.25, 7, 17.5],
    ['missing', 5, 'label-D', null, 3, null],
  ]);
  const [, cost, , discount, units] = target.fields;
  expect(copied.source).toMatchObject({
    format: 'derived',
    version: 3,
    sourceDatasetId: target.id,
    sourceTitle: targetTitle,
    recipe: {
      calculations: [
        {
          key: 'calculated:1',
          name: 'Line total',
          expression: expression(units.id, cost.id, discount.id),
        },
      ],
      filter: { fieldId: units.id, operator: 'atLeast', value: '3' },
      sort: { column: 'calculated:1', direction: 'desc' },
    },
  });
  expect(copied.source.sourceFields).toHaveLength(3);
  expect(copied.source.sourceFields).toEqual(
    expect.arrayContaining(
      [cost, discount, units].map(({ id, name, type }) => ({ id, name, type })),
    ),
  );
});

test('Data handles CSV and recent projects stay reachable at 200% scale', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 390, height: 650 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'File', exact: true })
    .click();
  const file = page.getByRole('menu', { name: 'File', exact: true });
  await expect(
    file.getByRole('menuitem', { name: /dataset|tabular/i }),
  ).toHaveCount(0);
  const recentTrigger = file.getByRole('menuitem', {
    name: 'Recent projects',
    exact: true,
  });
  await recentTrigger.hover();
  const recentProject = page
    .getByRole('menu', { name: 'Recent projects', exact: true })
    .getByRole('menuitem', { name: 'Untitled project', exact: true });
  await expect(recentProject).toBeVisible();
  await recentTrigger.click();
  await expect(recentProject).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(recentTrigger).toBeFocused();
  await page.keyboard.press('Escape');

  await activateOfficeMenu(page, 'Data');
  await expect(
    page
      .getByRole('menu', { name: 'Data', exact: true })
      .getByRole('menuitem', { name: 'Export dataset as CSV…', exact: true }),
  ).toBeDisabled();
  await page.keyboard.press('Escape');

  const data = page.getByRole('dialog', { name: 'Project data', exact: true });
  const importCsv = async (name: string, value: string) => {
    await expect(
      data.getByRole('button', { name: 'Choose file…', exact: true }),
    ).toBeVisible();
    await expect(
      data.getByRole('combobox', { name: 'Dataset', exact: true }),
    ).toHaveCount(0);
    await data
      .getByLabel(messages['data.importFile'], { exact: true })
      .setInputFiles({
        name,
        mimeType: 'text/csv',
        buffer: Buffer.from(value),
      });
    await data
      .getByRole('button', { name: 'Import dataset', exact: true })
      .click();
    await data.getByRole('button', { name: 'Close', exact: true }).click();
    await saved(page, messages);
  };

  await activateOfficeMenu(page, 'Data', 'Import dataset…');
  await importCsv('result.csv', 'City,Count\n"Berlin, DE",2\nMünchen,-4');
  await activateOfficeMenu(page, 'Data', 'Import dataset…');
  await importCsv('comparison.csv', 'City,Count\nHamburg,1');

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Data', exact: true })
    .click();
  await page
    .getByRole('menu', { name: 'Data', exact: true })
    .getByRole('menuitem', { name: 'Export dataset as CSV…', exact: true })
    .click();

  const csv = page.getByRole('dialog', { name: 'Export dataset', exact: true });
  const datasets = csv.getByRole('combobox', { name: 'Dataset', exact: true });
  await expect(datasets.getByRole('option')).toHaveCount(2);
  await datasets.selectOption({ label: 'result' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    csv.getByRole('button', { name: 'Export CSV', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('koxora-result.csv');
  expect(readFileSync((await download.path())!, 'utf8')).toBe(
    '\ufeff"City","Count"\r\n"Berlin, DE","2"\r\n"München","-4"\r\n',
  );
  await expect(csv).toHaveCount(0);

  await activateOfficeMenu(page, 'Data', 'Export dataset as CSV…');
  await expect(csv).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(csv).toHaveCount(0);

  await openData(page, messages);
  await data
    .getByRole('combobox', { name: 'Dataset', exact: true })
    .selectOption({ label: 'comparison' });
  await data.getByRole('button', { name: 'Export CSV…', exact: true }).click();
  await expect(datasets.locator('option:checked')).toHaveText('comparison');
});

test('German TSV import rejects malformed data and closing a corrected preview leaves the project unchanged', async ({
  page,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de', guiScale: 200 }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 650 });
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const dialog = await openData(page, messages);
  const file = dialog.getByLabel(messages['data.importFile'], { exact: true });
  const delimiter = dialog.getByRole('combobox', {
    name: messages['data.delimiter'],
    exact: true,
  });
  await file.setInputFiles({
    name: 'invalid.tsv',
    mimeType: 'text/tab-separated-values',
    buffer: Buffer.from('Region\tAnzahl\n"Ende fehlt\t1'),
  });
  await delimiter.selectOption('\t');
  await expect(dialog.getByRole('alert')).toBeVisible();
  const importButton = dialog.getByRole('button', {
    name: messages['data.import'],
    exact: true,
  });
  await expect(importButton).toBeDisabled();

  const header = dialog.getByRole('checkbox', {
    name: messages['data.header'],
    exact: true,
  });
  await file.setInputFiles({
    name: 'long-header.tsv',
    mimeType: 'text/tab-separated-values',
    buffer: Buffer.from(`${'X'.repeat(4097)}\tAnzahl\nNord\t1`),
  });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(importButton).toBeDisabled();
  await header.uncheck();
  await expect(importButton).toBeEnabled();

  await file.setInputFiles({
    name: 'regions.tsv',
    mimeType: 'text/tab-separated-values',
    buffer: Buffer.from('Nord\t1\nSüd\t2'),
  });
  await header.uncheck();
  await expect(
    dialog.getByRole('cell', { name: 'Nord', exact: true }),
  ).toBeVisible();
  await expect(importButton).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect((await exportArchive(page, messages)).project.datasets).toEqual([]);
});

test('imports a LibreOffice worksheet and refreshes its bound chart from CSV in one history step', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const dialog = await openData(page, messages);
  const file = dialog.getByLabel(messages['data.importFile'], { exact: true });
  const worksheet = dialog.getByRole('combobox', {
    name: messages['data.worksheet'],
    exact: true,
  });
  const close = dialog.getByRole('button', {
    name: messages['office.close'],
    exact: true,
  });
  await file.setInputFiles('tests/assets/sales-worksheets.ods');
  await expect(worksheet.locator('option:checked')).toHaveText('Cover');
  await worksheet.selectOption({ label: 'Sales East' });
  await expect(
    dialog.getByRole('cell', { name: '0012', exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await expect(
    dialog.getByRole('combobox', {
      name: messages['data.selected'],
      exact: true,
    }),
  ).toBeVisible();
  await close.click();

  await activateOfficeMenu(
    page,
    messages['office.menu.data'],
    messages['data.chartMenu'],
  );
  await page
    .getByRole('dialog', { name: messages['chart.insertTitle'], exact: true })
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  const chart = page.locator('svg[data-chart]');
  await expect(chart).toBeVisible();
  const categories = chart.locator('[data-chart-category]');
  await expect(categories).toHaveText([
    '2026-11-24',
    '2026-11-25',
    '2026-11-26',
  ]);
  const { project: before } = await exportArchive(page, messages);
  const [original] = before.datasets;
  expect(original.source).toMatchObject({
    format: 'ods',
    worksheet: 'Sales East',
  });
  expect(original.fields.map(({ type }) => type)).toEqual([
    'string',
    'number',
    'boolean',
    'date',
    'string',
  ]);
  expect(
    original.rows.map((row) => original.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['München', 12.5, true, '2026-11-24', '0012'],
    ['Berlin', 9, false, '2026-11-25', '0023'],
    ['Bremen', -3, true, '2026-11-26', '0034'],
  ]);

  await openData(page, messages);
  const refresh = dialog.getByRole('button', {
    name: messages['data.refresh'],
    exact: true,
  });
  const apply = dialog.getByRole('button', {
    name: messages['data.refreshApply'],
    exact: true,
  });
  await refresh.click();
  await dialog
    .getByLabel(messages['data.file'], { exact: true })
    .setInputFiles({
      name: 'new-sales.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'Region,Amount,Active,Day,Code\nDresden,21,false,2026-11-27,0045\nKiel,17,true,2026-11-28,0056',
      ),
    });
  await expect(
    dialog.getByRole('cell', { name: 'Dresden', exact: true }),
  ).toBeVisible();
  await apply.click();
  await close.click();
  await expect(categories).toHaveText(['2026-11-27', '2026-11-28']);

  const { project: after } = await exportArchive(page, messages);
  const [updated] = after.datasets;
  expect(after.datasets).toHaveLength(1);
  expect(updated.id).toBe(original.id);
  expect(updated.title).toBe(original.title);
  expect(updated.fields).toEqual(original.fields);
  expect(updated.source).toMatchObject({ format: 'csv', header: true });
  expect(
    updated.rows.map((row) => updated.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['Dresden', 21, false, '2026-11-27', '0045'],
    ['Kiel', 17, true, '2026-11-28', '0056'],
  ]);
  expect(after.documents[0].pages[0].nodes[0].dataBindings).toEqual(
    before.documents[0].pages[0].nodes[0].dataBindings,
  );
  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  await expect(categories).toHaveText([
    '2026-11-24',
    '2026-11-25',
    '2026-11-26',
  ]);
  expect((await exportArchive(page, messages)).project.datasets).toEqual([
    original,
  ]);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');
  await expect(categories).toHaveText(['2026-11-27', '2026-11-28']);
  expect((await exportArchive(page, messages)).project.datasets).toEqual([
    updated,
  ]);
});

test('German refresh rejects an incompatible header and preserves the saved rows after cancellation', async ({
  page,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de', guiScale: 200 }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 650 });
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);
  const dialog = await openData(page, messages);
  await dialog
    .getByLabel(messages['data.importFile'], { exact: true })
    .setInputFiles({
      name: 'bestellungen.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Region,Menge\nNord,1'),
    });
  await dialog
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await dialog
    .getByRole('button', { name: messages['data.refresh'], exact: true })
    .click();
  const apply = dialog.getByRole('button', {
    name: messages['data.refreshApply'],
    exact: true,
  });
  const file = dialog.getByLabel(messages['data.file'], { exact: true });
  await file.setInputFiles({
    name: 'neue-bestellungen.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Menge,Region\n2,Süd'),
  });
  await expect(dialog.getByRole('alert')).toHaveText(
    messages['data.error.refreshSchema'],
  );
  await expect(apply).toBeDisabled();
  await file.setInputFiles({
    name: 'neue-bestellungen.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Region,Menge\nSüd,2'),
  });
  await expect(apply).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(
    dialog.getByRole('cell', { name: 'Nord', exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const { project } = await exportArchive(page, messages);
  expect(
    project.datasets.map(({ fields, rows }) =>
      rows.map((row) => fields.map(({ id }) => row[id])),
    ),
  ).toEqual([[['Nord', 1]]]);
});
