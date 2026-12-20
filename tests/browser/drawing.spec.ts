import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './download-test';
import {
  importProject,
  BRUSH_KEY,
  BRUSH_FEATURE,
} from '../../packages/project/src/index';
import {
  readFreehand,
  strokePosition,
} from '../../packages/editor-core/src/index';
const canvas = (p: Page) => p.locator('.interactive-canvas');
const tool = (p: Page, name: string) => p.locator(`[data-ink="${name}"]`);
const strokes = (p: Page) => canvas(p).locator('[data-node-id]');
async function start(page: Page) {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(canvas(page)).toHaveAttribute('data-camera', /zoom/);
  const tab = page.locator('[data-ribbon-tab="shapes"]');
  await tab.press('ArrowRight');
  await expect(
    page.getByRole('tab', { name: 'Draw', exact: true }),
  ).toBeFocused();
}
async function archive(page: Page) {
  const button = page.getByRole('button', {
    name: 'Download project',
    exact: true,
  });
  await expect(button).toBeEnabled();
  const result = page.waitForEvent('download');
  await button.click();
  const project = await importProject(
    new Uint8Array(readFileSync((await (await result).path())!)),
  );
  await expect(button).toBeEnabled();
  return project;
}
async function penSamples(page: Page, y: number) {
  await canvas(page).evaluate((element, y) => {
    const capture = element.setPointerCapture;
    element.setPointerCapture = () => {};
    try {
      const b = element.getBoundingClientRect();
      for (const [i, type] of [
        'pointerdown',
        'pointermove',
        'pointermove',
        'pointerup',
      ].entries()) {
        if (i === 2) {
          for (const touch of [
            'pointerdown',
            'pointermove',
            'pointerup',
            'lostpointercapture',
          ]) {
            element.dispatchEvent(
              new PointerEvent(touch, {
                pointerId: 24,
                pointerType: 'touch',
                bubbles: true,
                cancelable: true,
                button: 0,
                buttons: touch === 'pointerup' ? 0 : 1,
                clientX: b.x + 15,
                clientY: b.y + 15,
              }),
            );
          }
        }
        // Supply consistent angles for engines that derive tilt from altitude.
        const tiltX = [10, 40, 75, 75][i];
        element.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 23,
            pointerType: 'pen',
            button: 0,
            buttons: i === 3 ? 0 : 1,
            pressure: [0.1, 0.5, 1, 0][i],
            tiltX,
            tiltY: 0,
            altitudeAngle: ((90 - tiltX) * Math.PI) / 180,
            azimuthAngle: 0,
            clientX: b.x + b.width / 2 + (Math.min(i, 2) - 1) * 100,
            clientY: b.y + b.height / 2 + y,
          }),
        );
      }
    } finally {
      element.setPointerCapture = capture;
    }
  }, y);
}
test('stylus strokes store widths, render as filled paths and erase together in a single undo step', async ({
  page,
}) => {
  await start(page);
  for (const [i, name] of ['pressure', 'tilt'].entries()) {
    await tool(page, name).click();
    await expect(tool(page, name)).toHaveAttribute('aria-pressed', 'true');
    await penSamples(page, i === 0 ? -45 : 45);
    await expect(strokes(page)).toHaveCount(i + 1);
    const path = strokes(page).nth(i).locator('.scene-node');
    await expect(path).toHaveAttribute('d', /^M.+A.+Z$/);
    await expect(path).toHaveAttribute('fill', '#7c3aed');
    await expect(path).toHaveAttribute('stroke', 'none');
  }
  const project = await archive(page);
  expect(project.manifest.requiredFeatures).toContain(BRUSH_FEATURE);
  for (const [i, node] of project.documents[0].pages[0].nodes.entries()) {
    const points = readFreehand(node)!;
    expect(points).toHaveLength(3);
    expect(points[0].width!).toBeLessThan(points[1].width!);
    expect(points[1].width!).toBeLessThan(points[2].width!);
    expect(node.extensions[BRUSH_KEY]).toMatchObject({
      brush: i ? 'tilt' : 'pressure',
    });
  }
  await tool(page, 'strokeEraser').click();
  await canvas(page).press('Enter');
  await expect(strokes(page)).toHaveCount(2);
  const b = (await canvas(page).boundingBox())!;
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  await page.mouse.move(x, y - 100);
  await page.mouse.down();
  await page.mouse.move(x, y + 100);
  await expect(strokes(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(strokes(page)).toHaveCount(0);
  await canvas(page).press('ControlOrMeta+z');
  await expect(strokes(page)).toHaveCount(2);
  expect((await archive(page)).documents).toEqual(project.documents);
});
test('editing samples supports pointer, keyboard, touch controls, cancellation and retention on reload', async ({
  page,
}) => {
  await start(page);
  await tool(page, 'pen').click();
  await penSamples(page, 0);
  await expect(strokes(page)).toHaveCount(1);
  await tool(page, 'points').click();
  const handle = page.locator('.ink-current');
  await expect(handle).toBeVisible();
  await canvas(page).press('PageDown');
  await expect(page.getByText('Point 2 of 3')).toBeVisible();
  const center = () =>
    // The overlay replaces its SVG handles on repaint. Resolve and measure
    // the current handle in one frame, inside the stable canvas.
    canvas(page).evaluate((el) => {
      const box = el.querySelector('.ink-current')!.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
  const canvasBox = (await canvas(page).boundingBox())!;
  await expect
    .poll(async () =>
      Math.abs((await center()).x - (canvasBox.x + canvasBox.width / 2)),
    )
    .toBeLessThan(2);
  const { x, y } = await center();
  // Mouse input may be rounded to whole CSS pixels, unlike SVG coordinates.
  const targetY = Math.round(y) + 65;
  const offset = targetY - y;
  await page.mouse.move(Math.round(x), Math.round(y));
  await page.mouse.down();
  await page.mouse.move(Math.round(x), targetY, { steps: 4 });
  await page.mouse.up();
  await expect(handle).toBeVisible();
  await expect.poll(async () => (await center()).y - y).toBeCloseTo(offset, 0);
  const moved = (await archive(page)).documents[0].pages[0].nodes[0];
  const positions = readFreehand(moved)!.map((p) =>
    strokePosition(p, moved.geometry),
  );
  expect(positions[1].y - positions[0].y).toBeCloseTo(offset, 0);
  expect(positions[0].y).toBeCloseTo(positions[2].y, 4);
  await canvas(page).press('Shift+ArrowUp');
  await page.getByRole('button', { name: 'Insert midpoint' }).click();
  await expect(page.getByText('Point 3 of 4')).toBeVisible();
  await canvas(page).press('Delete');
  await expect(page.getByText('Point 3 of 3')).toBeVisible();
  await canvas(page).press('ControlOrMeta+z');
  await expect(page.getByText('Point 3 of 4')).toBeVisible();
  await page.getByRole('button', { name: 'Remove point' }).click();
  await expect(page.getByText('Point 3 of 3')).toBeVisible();
  await tool(page, 'strokeEraser').click();
  // The ribbon changes height when leaving point editing. Wait for the
  // painted stroke to settle, then touch a point on the path itself.
  const path = strokes(page).locator('.scene-node');
  await path.hover({ trial: true, force: true });
  const first = await path.evaluate(async (el) => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const line = el as SVGPathElement;
    const p = line.getPointAtLength(0).matrixTransform(line.getScreenCTM()!);
    return { x: p.x, y: p.y };
  });
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await expect(strokes(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(strokes(page)).toHaveCount(1);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(strokes(page)).toHaveCount(1);
  const node = (await archive(page)).documents[0].pages[0].nodes[0];
  const samples = readFreehand(node)!;
  expect(samples).toHaveLength(3);
  expect(
    strokePosition(samples[1], node.geometry).y - positions[0].y,
  ).toBeCloseTo(offset - 10, 0);
  expect(node.extensions[BRUSH_KEY]).toBeUndefined();
});
test('drawing controls remain reachable at 390px and 200% in German', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de', guiScale: 200, accessibility: true }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Neues Projekt', exact: true })
    .click();
  await page.locator('[data-ribbon-tab="drawing"]').click();
  for (const name of [
    'pressure',
    'tilt',
    'highlighter',
    'eraser',
    'strokeEraser',
    'points',
  ]) {
    await tool(page, name).click();
    await expect(tool(page, name)).toHaveAttribute('aria-pressed', 'true');
  }
  const ribbon = page.locator('.compact-tool-ribbon');
  expect(
    await ribbon.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test('Insert → Connections disarms the eraser and focuses its own search', async ({
  page,
}) => {
  await start(page);
  await tool(page, 'pen').click();
  await penSamples(page, 0);
  await expect(strokes(page)).toHaveCount(1);
  await tool(page, 'eraser').click();
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Insert', exact: true })
    .click();
  await page
    .getByRole('menuitem', { name: 'Connections…', exact: true })
    .click();
  await expect(page.locator('.ribbon-search input')).toBeFocused();
  const path = (await strokes(page).locator('.scene-node').boundingBox())!;
  await page.mouse.click(path.x + path.width / 2, path.y);
  await expect(strokes(page)).toHaveCount(1);
});

test('color and size are chosen before drawing, without recoloring selected strokes', async ({
  page,
}) => {
  await start(page);
  const bar = page.getByRole('group', { name: 'Next stroke', exact: true });
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-ink-color]')).toHaveCount(10);
  await bar.getByRole('button', { name: 'Red', exact: true }).click();
  await expect(tool(page, 'pen')).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('spinbutton', { name: 'Brush size' }).fill('12');
  await expect(bar.locator('.ink-preview path').last()).toHaveAttribute(
    'stroke',
    '#dc2626',
  );
  await expect(bar.locator('.ink-preview path').last()).toHaveAttribute(
    'stroke-width',
    '12',
  );
  await penSamples(page, -48);
  await expect(strokes(page)).toHaveCount(1);
  await tool(page, 'pressure').click();
  const hex = bar.getByRole('textbox', { name: 'Hex color code' });
  await hex.fill('#086A42');
  await hex.press('Enter');
  await expect(bar.locator('input[type=color]')).toHaveValue('#086a42');
  await bar.getByRole('slider').press('Home');
  await expect(bar.getByRole('spinbutton')).toHaveValue('1');
  await penSamples(page, 45);
  await expect(strokes(page)).toHaveCount(2);
  await expect(strokes(page).first().locator('.scene-node')).toHaveAttribute(
    'stroke',
    '#dc2626',
  );
  await expect(strokes(page).first().locator('.scene-node')).toHaveAttribute(
    'stroke-width',
    '12',
  );
  await expect(strokes(page).last().locator('.scene-node')).toHaveAttribute(
    'fill',
    '#086a42',
  );
  const project = await archive(page);
  expect(
    project.documents[0].pages[0].nodes.map(
      (node) => node.extensions['org.koxora.element'],
    ),
  ).toMatchObject([
    { style: { stroke: '#dc2626', strokeWidth: 12 } },
    { style: { stroke: '#086a42', strokeWidth: 1 } },
  ]);
});

test('typing a short hex code switches from erasing to drawing before the first contact', async ({
  page,
}) => {
  await start(page);
  await tool(page, 'pen').click();
  await penSamples(page, 0);
  await tool(page, 'eraser').click();
  const bar = page.getByRole('group', { name: 'Next stroke', exact: true });
  const hex = bar.getByRole('textbox', { name: 'Hex color code' });
  await hex.fill('#abc');
  await expect(tool(page, 'pen')).toHaveAttribute('aria-pressed', 'true');
  const box = (await canvas(page).boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 56);
  await page.mouse.up();
  await expect(strokes(page)).toHaveCount(2);
  await expect(strokes(page).last().locator('.scene-node')).toHaveAttribute(
    'stroke',
    '#aabbcc',
  );
  await hex.fill('#ac0303');
  await hex.press('Escape');
  await expect(bar.locator('input[type=color]')).toHaveValue('#aabbcc');
  const size = bar.getByRole('spinbutton');
  await size.fill('1.5');
  await size.blur();
  await expect(size).toHaveValue('3');
  await expect(bar.getByRole('slider')).toHaveValue('3');
});

test('handwriting groups strokes without connecting gaps, moves as one and starts fresh on demand', async ({
  page,
}) => {
  await start(page);
  await tool(page, 'pen').click();
  const group = page.getByRole('checkbox', { name: 'Group strokes' });
  await expect(group).toBeChecked();
  await penSamples(page, -48);
  await expect(strokes(page)).toHaveCount(1);
  await penSamples(page, 48);
  const path = strokes(page).locator('.scene-node');
  await expect(path).toHaveAttribute('d', /^M[^M]+M/);
  const original = (await archive(page)).documents[0].pages[0].nodes;
  expect(original).toHaveLength(1);
  expect(readFreehand(original[0])?.[3].start).toBe(true);
  await canvas(page).press('ControlOrMeta+z');
  await expect(path).toHaveAttribute('d', /^M[^M]+$/);
  await canvas(page).press('ControlOrMeta+Shift+z');
  await expect(path).toHaveAttribute('d', /^M[^M]+M/);
  await canvas(page).press('ControlOrMeta+z');
  await expect(path).toHaveAttribute('d', /^M[^M]+$/);
  await penSamples(page, 48);
  await expect(path).toHaveAttribute('d', /^M[^M]+M/);
  await tool(page, 'select').click();
  await canvas(page).press('Alt+ArrowRight');
  const moved = (await archive(page)).documents[0].pages[0].nodes[0];
  expect(moved.geometry.x).toBeCloseTo(original[0].geometry.x + 1);
  expect(readFreehand(moved)).toEqual(readFreehand(original[0]));
  await tool(page, 'pen').click();
  await penSamples(page, -22);
  await expect(strokes(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'New element', exact: true }).click();
  await penSamples(page, 0);
  await expect(strokes(page)).toHaveCount(3);
  await group.uncheck();
  await penSamples(page, 22);
  await expect(strokes(page)).toHaveCount(4);
  await penSamples(page, 32);
  await expect(strokes(page)).toHaveCount(5);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(strokes(page)).toHaveCount(5);
  await expect(strokes(page).first().locator('.scene-node')).toHaveAttribute(
    'd',
    /^M[^M]+M/,
  );
});

test('the local eraser previews a cut and retains the other strokes across undo and reload', async ({
  page,
}) => {
  await start(page);
  await tool(page, 'pen').click();
  await penSamples(page, -50);
  await expect(strokes(page)).toHaveCount(1);
  await penSamples(page, 50);
  const path = strokes(page).locator('.scene-node');
  await expect(path).toHaveAttribute('d', /^M[^M]+M/);
  const before = (await archive(page)).documents;
  await tool(page, 'eraser').click();
  await page.getByRole('slider', { name: /Eraser size/ }).press('ArrowRight');
  await expect(page.locator('.eraser-size output')).toHaveText('20 px');
  const hit = async () =>
    path.evaluate(async (el) => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const line = el as SVGPathElement;
      const p = line.getPointAtLength(50).matrixTransform(line.getScreenCTM()!);
      return { x: p.x, y: p.y };
    });
  const point = await hit();
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect(path).toHaveAttribute('d', /^M[^M]+M[^M]+M/);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(path).toHaveAttribute('d', /^M[^M]+M[^M]+$/);
  await tool(page, 'eraser').click();
  const again = await hit();
  await page.mouse.click(again.x, again.y);
  await expect(path).toHaveAttribute('d', /^M[^M]+M[^M]+M/);
  const after = (await archive(page)).documents;
  const nodes = after[0].pages[0].nodes;
  expect(nodes).toHaveLength(1);
  expect(nodes[0].id).toBe(before[0].pages[0].nodes[0].id);
  expect(readFreehand(nodes[0])!.filter((p) => p.start)).toHaveLength(2);
  await canvas(page).press('ControlOrMeta+z');
  await expect(path).toHaveAttribute('d', /^M[^M]+M[^M]+$/);
  expect((await archive(page)).documents).toEqual(before);
  await canvas(page).press('ControlOrMeta+Shift+z');
  await expect(path).toHaveAttribute('d', /^M[^M]+M[^M]+M/);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(path).toHaveAttribute('d', /^M[^M]+M[^M]+M/);
  expect((await archive(page)).documents).toEqual(after);
});

test('the highlighter keeps separate defaults and the three pen previews differ', async ({
  page,
}) => {
  await start(page);
  const previews = new Set();
  for (const name of ['pen', 'pressure', 'tilt']) {
    await tool(page, name).click();
    previews.add(
      await page.locator('.ink-preview path').last().getAttribute('d'),
    );
  }
  expect(previews.size).toBe(3);
  await tool(page, 'highlighter').click();
  const size = page.getByRole('spinbutton', { name: 'Brush size' });
  await expect(size).toHaveValue('18');
  await penSamples(page, -30);
  const path = strokes(page).first().locator('.scene-node');
  await expect(path).toHaveAttribute('stroke', '#facc15');
  await expect(path).toHaveAttribute('opacity', '0.35');
  await size.fill('24');
  await tool(page, 'pen').click();
  await expect(size).toHaveValue('3');
  await penSamples(page, 30);
  await expect(strokes(page)).toHaveCount(2);
  await tool(page, 'highlighter').click();
  await expect(size).toHaveValue('24');
});
