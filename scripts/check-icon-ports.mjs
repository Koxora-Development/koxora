// Optional full-catalog check. Use the same Node and Chromium as Playwright.
import { readdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import {
  iconContour,
  iconPortDirections,
} from '../packages/editor-core/src/icon-contour.ts';

const directory = new URL(
  '../packages/editor-core/src/artwork/',
  import.meta.url,
);
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
});
const errors = [];
const counts = new Map();
try {
  const page = await browser.newPage();
  for (const file of readdirSync(directory).filter((name) =>
    name.endsWith('.json'),
  )) {
    const paths = JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
    const shapes = Object.entries(paths).map(([name, value]) => {
      const parts = JSON.parse(value);
      const get = iconContour(parts);
      const anchors = iconPortDirections(
        get,
        parts.some((part) => part.dash),
      )(96, 96);
      const points = anchors.map(({ x, y }) =>
        get({ x: x * 24, y: y * 24 }, 24, 24),
      );
      counts.set(points.length, (counts.get(points.length) ?? 0) + 1);
      return { name, parts, points };
    });
    const invalid = await page.evaluate((symbols) => {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.scale(8, 8);
      ctx.lineCap = ctx.lineJoin = 'round';
      const failed = [];
      for (const { name, parts, points } of symbols) {
        const paths = parts.map((part) => ({ part, path: new Path2D(part.d) }));
        const unique = new Set(
          points.map(({ x, y }) => x.toFixed(2) + ',' + y.toFixed(2)),
        );
        if (!points.length || unique.size !== points.length)
          failed.push(name + ' empty or overlapping');
        for (const { x, y } of points) {
          if (!Number.isFinite(x + y) || x < 0 || y < 0 || x > 24 || y > 24)
            failed.push(name + ' outside symbol');
          // Allow 0.1 view-box units on a fill boundary for curve flattening
          // and the independent Chromium path approximation.
          const painted = paths.some(({ part, path }) => {
            ctx.setLineDash(part.dash ?? []);
            ctx.lineWidth = (part.width ?? 6) / 4;
            if (part.stroke && ctx.isPointInStroke(path, x * 8, y * 8))
              return true;
            if (!part.fill) return false;
            ctx.lineWidth = 0.2;
            return (
              ctx.isPointInPath(
                path,
                x * 8,
                y * 8,
                part.evenOdd ? 'evenodd' : 'nonzero',
              ) || ctx.isPointInStroke(path, x * 8, y * 8)
            );
          });
          if (!painted) failed.push(name + ' disconnected');
        }
      }
      return failed;
    }, shapes);
    errors.push(...invalid.map((error) => file + ' ' + error));
  }
} finally {
  await browser.close();
}
const total = [...counts.values()].reduce((a, b) => a + b, 0);
const points = [...counts.entries()].reduce(
  (a, [n, count]) => a + n * count,
  0,
);
console.log({
  symbols: total,
  points,
  distribution: Object.fromEntries(counts),
});
if (errors.length || !total)
  throw new Error(JSON.stringify(errors.slice(0, 40)));
