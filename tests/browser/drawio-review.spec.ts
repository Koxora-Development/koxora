import { readFileSync } from 'node:fs';
import { readConnection } from '../../packages/editor-core/src/index';
import { expect, test, type Page } from './download-test';
import {
  confirm,
  download,
  load,
  open,
  packed,
  waitForOffline,
} from './drawio-helpers';

const example = readFileSync('docs/examples/conversion-review.drawio', 'utf8');

async function saveReport(page: Page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save report (.txt)' }).press('Enter');
  const file = await pending;
  expect(file.suggestedFilename()).toBe('koxora-drawio-report.txt');
  const report = new TextDecoder('utf-8', { fatal: true }).decode(
    readFileSync((await file.path())!),
  );
  expect(report).toMatch(/^Koxora Studio \| draw\.io \| 1\n/);
  expect(report).toContain('draw.io conversion report');
  return report;
}

test('download every page of the conversion report offline without losing a filtered preview', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await waitForOffline(page);
  await context.setOffline(true);
  const dialog = await open(page);
  const extra = Array.from(
    { length: 22 },
    (_, i) =>
      `<mxCell id="extra-${i}" parent="1" vertex="1" value="Private ${i}" style="shadow=1"><mxGeometry x="${100 * i}" width="80" height="40"/></mxCell>`,
  ).join('');
  await load(
    page,
    example
      .replace('</root>', extra + '</root>')
      .replace(
        'id="backup-link"',
        'id="backup-link" link="https://example.invalid/private"',
      ),
    'Private-source.drawio',
  );
  const rows = dialog.locator('.drawio-changes li');
  await expect(rows).toHaveCount(20);
  const pages = dialog.getByRole('combobox');
  await pages.selectOption('1');
  const find = dialog.getByRole('searchbox');
  await find.fill('Annex Office');
  const locate = rows.getByRole('button');
  await locate.press('Enter');
  const frame = dialog.locator('rect.source-highlight');
  await expect(frame).toHaveCount(1);
  const report = await saveReport(page);
  const [campus, annex] = report.split('2 / 2 · "Annex"');
  expect(campus).toContain('1 / 2 · "Campus"');
  expect(campus).toMatch(/"gateway".*fontFamily/);
  expect(annex).toMatch(/"gateway".*fontFamily/);
  expect(report.match(/extra-\d+\b/g)).toHaveLength(22);
  expect(report).toContain('edgeLabel');
  expect(report).toContain('background');
  expect(report).not.toMatch(
    /Köln Office|Annex Office|Spare unit|10 Gbit|Private|Campus Sans|example\.invalid|mxCell|#ffffff/,
  );
  await expect(pages).toHaveValue('1');
  await expect(find).toHaveValue('Annex Office');
  await expect(locate).toHaveAttribute('aria-pressed', 'true');
  await expect(frame).toHaveCount(1);
  await expect(confirm(page)).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Open project', exact: true }),
  ).toHaveCount(0);
});

test('the report reflects lane choices and page links, and cannot be reused after invalid input', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const sample = readFileSync('docs/examples/folded-lanes.drawio', 'utf8');
  await load(
    page,
    sample.replace('id="delivery"', 'id="delivery" link="data:page/id,review"'),
  );
  const toggle = dialog.getByRole('checkbox', {
    name: 'Expand collapsed swimlanes on all pages',
  });
  await expect(toggle).not.toBeChecked();
  const before = await saveReport(page);
  expect(before.match(/Expanded on import · 0/g)).toHaveLength(2);
  await toggle.press('Space');
  await expect(dialog.locator('[data-swimlane-header]')).toHaveCount(2);
  const after = await saveReport(page);
  expect(after.match(/Expanded on import · 1/g)).toHaveLength(2);
  expect(after).toContain('"delivery" → 2');
  expect(after).not.toMatch(/data:page|Internal note|Check details/);
  await expect(toggle).toBeChecked();
  await load(page, '<invalid/>', 'Invalid.drawio');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Save report (.txt)', disabled: false }),
  ).toHaveCount(0);
});

test('find a change, frame its object or parent cable and import all original geometry offline', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await waitForOffline(page);
  const dialog = await open(page);
  await context.setOffline(true);
  const model = example.match(
    /<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/,
  )![0];
  await load(page, example.replace(model, packed(model)));
  const find = dialog.getByRole('searchbox', {
    name: 'Find a cell ID, label or property',
  });
  const rows = dialog.locator('.drawio-changes li');
  await expect(rows).toHaveCount(4);
  const svg = dialog.locator('svg.diagram-text-preview');
  const overview = await svg.getAttribute('viewBox');
  const frame = svg.locator('rect.source-highlight');
  const cable = svg.locator('path.source-highlight');
  await find.fill('  KÖLN ');
  await expect(rows).toHaveCount(1);
  const locate = dialog.getByRole('button', {
    name: /Show in preview · gateway · Köln Office/,
  });
  await locate.press('Enter');
  await expect(locate).toBeFocused();
  await expect(locate).toHaveAttribute('aria-pressed', 'true');
  await expect(frame).toHaveCount(1);
  await expect(svg).not.toHaveAttribute('viewBox', overview!);
  const bounds = await frame.evaluate((rect) => {
    const { x, width } = (rect as SVGRectElement).getBBox();
    return { x, width };
  });
  expect(bounds.x).toBeLessThan(52);
  expect(bounds.x + bounds.width).toBeGreaterThan(244);
  const viewport = dialog.locator('.source-viewport');
  const height = await viewport.evaluate(
    (el) => el.getBoundingClientRect().height,
  );
  for (let i = 0; i < 3; i++)
    await dialog
      .getByRole('button', { name: 'Zoom in', exact: true })
      .press('Enter');
  await expect(svg).toHaveAttribute('style', /337.5%/);
  expect(
    await viewport.evaluate((el) => el.getBoundingClientRect().height),
  ).toBe(height);
  const distance = await frame.evaluate((el) => {
    const target = el.getBoundingClientRect();
    const parent = el.closest('.source-viewport')!;
    const box = parent.getBoundingClientRect();
    return [
      target.x + target.width / 2 - box.x - parent.clientWidth / 2,
      target.y + target.height / 2 - box.y - parent.clientHeight / 2,
    ];
  });
  for (const delta of distance) expect(Math.abs(delta)).toBeLessThan(2);
  await find.fill('edgeLABEL');
  await expect(frame).toHaveCount(0);
  await expect(svg).toHaveAttribute('viewBox', overview!);
  await expect(svg).toHaveAttribute('style', /100%/);
  await expect(rows).toHaveCount(1);
  await rows
    .getByRole('button', { name: /speed · Fiber 10 Gbit\/s/ })
    .press('Enter');
  const path = await svg
    .locator('[data-connection-id] .scene-connection')
    .first()
    .getAttribute('d');
  await expect(cable).toHaveAttribute('d', path!);
  await dialog
    .getByRole('button', { name: 'Fit content', exact: true })
    .click();
  await expect(cable).toHaveCount(0);
  await expect(svg).toHaveAttribute('viewBox', overview!);
  await expect(find).toHaveValue('edgeLABEL');
  await find.fill('backup-link');
  await rows.getByRole('button').press('Enter');
  await expect(cable).not.toHaveAttribute('d', path!);
  await dialog.getByRole('combobox').selectOption('1');
  await expect(find).toHaveValue('');
  await expect(cable).toHaveCount(0);
  await expect(rows.getByRole('button')).toHaveCount(1);
  await expect(rows.getByRole('button')).toContainText('Annex Office');
  await rows.getByRole('button').click();
  await expect(frame).toHaveCount(1);
  await expect(dialog).not.toContainText('Spare unit');
  await find.fill('Spare unit');
  await expect(rows).toHaveCount(0);
  await expect(dialog.getByText('No matching changes.')).toBeVisible();
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const result = await download(page);
  const [office, annex] = result.documents[0].pages;
  expect(office.nodes).toHaveLength(4);
  expect(office.nodes[0].geometry).toMatchObject({
    x: 52,
    y: 200,
    width: 192,
    height: 96,
  });
  expect(office.connections).toHaveLength(3);
  expect(readConnection(office.connections[0]).label).toBe('Fiber\n10 Gbit/s');
  expect(annex.nodes).toHaveLength(2);
  expect(annex.nodes[0].geometry).toMatchObject({
    x: 350,
    y: 100,
    rotation: 10,
  });
  expect(JSON.stringify(result.documents)).not.toMatch(
    /backup-link|edgeLABEL|source-highlight/,
  );
});

test('zoom follows the real cable under a separate formatted caption', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  const dialog = await open(page);
  await load(
    page,
    example
      .replace('strokeWidth=3;', 'strokeWidth=24;')
      .replace(
        'value="10 Gbit/s" style="edgeLabel;"',
        'value="&lt;b&gt;10 Gbit/s&lt;/b&gt;" style="edgeLabel;html=1;"',
      ),
  );
  await dialog.getByRole('searchbox').fill('edgeLabel');
  await dialog.locator('.drawio-locate').press('Enter');
  const cable = dialog.locator('path.source-highlight');
  for (let i = 0; i < 4; i++) {
    await dialog
      .getByRole('button', { name: 'Zoom in', exact: true })
      .press('Enter');
    expect(
      await cable.evaluate((el) => {
        const viewport = el
          .closest('.source-viewport')!
          .getBoundingClientRect();
        const path = el.getBoundingClientRect();
        const transform = (el as SVGPathElement).getScreenCTM()!;
        const lineWidth = 24 * Math.hypot(transform.a, transform.b);
        return (
          parseFloat(getComputedStyle(el).strokeWidth) > lineWidth + 9 &&
          path.y >= viewport.top &&
          path.y <= viewport.bottom &&
          path.right > viewport.left &&
          path.left < viewport.right
        );
      }),
    ).toBe(true);
  }
});

test('hidden and empty captions do not borrow the cable label or reveal skipped text', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const input = example.replace(
    '<mxCell id="speed"',
    `
    <mxCell id="hidden" parent="uplink" vertex="1" value="Secret A" visible="0" style="edgeLabel;"/>
    <mxCell id="css" parent="uplink" vertex="1" value="&lt;span style=&quot;display:none&quot;&gt;Secret B&lt;/span&gt;" style="edgeLabel;html=1"/>
    <mxCell id="blank" parent="uplink" vertex="1" value=" " style="edgeLabel;"/>
    <mxCell id="empty" parent="uplink" vertex="1" style="edgeLabel;"/>
    <mxCell id="speed"`,
  );
  await load(page, input);
  const find = dialog.getByRole('searchbox');
  const rows = dialog.locator('.drawio-changes li');
  await find.fill('edgeLabel');
  await expect(rows).toHaveCount(5);
  await expect(rows.getByRole('button')).toHaveCount(1);
  await expect(dialog).not.toContainText('Secret');
  await find.fill('Secret');
  await expect(rows).toHaveCount(0);
  await find.fill('Fiber');
  await expect(rows).toHaveCount(1);
  await rows.getByRole('button').press('Enter');
  await expect(dialog.locator('path.source-highlight')).toHaveCount(1);
  await load(
    page,
    example
      .replace('endArrow=none;', 'opacity=0;endArrow=none;')
      .replace('10 Gbit/s', 'Separate secret')
      .replace('rounded=1;', 'opacity=0;rounded=1;'),
    'Invisible.drawio',
  );
  await expect(find).toHaveValue('');
  await expect(dialog.locator('.drawio-changes')).not.toContainText(
    'Separate secret',
  );
  await expect(
    rows.filter({ hasText: 'gateway' }).getByRole('button'),
  ).toHaveCount(0);
  await find.fill('Separate secret');
  await expect(rows).toHaveCount(0);
  await load(
    page,
    example.replaceAll('Köln Office', 'New gateway'),
    'Next.drawio',
  );
  await expect(find).toHaveValue('');
  await expect(dialog.locator('.source-highlight')).toHaveCount(0);
  await expect(rows.first()).toContainText('New gateway');
  await rows.first().getByRole('button').click();
  await load(page, '<invalid/>', 'Invalid.drawio');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(find).toHaveCount(0);
  await expect(confirm(page)).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Open project', exact: true }),
  ).toHaveCount(0);
});

test('keyboard paging and long labels fit at 200% in a narrow preview', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  await page.goto('/');
  const dialog = await open(page);
  const long = 'X'.repeat(220);
  const shapes = Array.from(
    { length: 42 },
    (_, i) =>
      `<mxCell id="id-${i}-${long}" vertex="1" parent="1" style="shadow=1" value="Device ${i} ${long}"><mxGeometry x="${100 * i}" width="80" height="40"/></mxCell>`,
  ).join('');
  await load(
    page,
    '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
      shapes +
      '</root></mxGraphModel>',
  );
  const rows = dialog.locator('.drawio-changes li');
  const next = dialog.getByRole('button', { name: 'Next rows' });
  await expect(rows).toHaveCount(20);
  await next.press('Enter');
  await expect(rows.first()).toContainText('Device 20');
  await next.press('Enter');
  await expect(rows).toHaveCount(2);
  await expect(next).toBeDisabled();
  await rows.last().getByRole('button').press('Enter');
  await expect(dialog.locator('rect.source-highlight')).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
  expect(
    await dialog.evaluate((el) =>
      [
        el,
        ...el.querySelectorAll(
          '.drawio-review,.drawio-details,.drawio-changes,.drawio-results,.drawio-locate,.source-preview-tools',
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    ),
  ).toEqual([]);
  await dialog.getByRole('button', { name: 'Previous rows' }).press('Enter');
  await expect(dialog.locator('rect.source-highlight')).toHaveCount(0);
  const find = dialog.getByRole('searchbox');
  await find.fill('id-4-');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Device 4 ');
  expect(
    await find.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(23);
  await find.fill('');
  await expect(rows.first()).toContainText('Device 0 ');
  await rows.first().getByRole('button').press('Enter');
  await rows.first().getByRole('button').press('Enter');
  await expect(dialog.locator('.source-highlight')).toHaveCount(0);
});
