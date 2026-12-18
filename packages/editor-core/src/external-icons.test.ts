import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  createProject,
  exportProject,
  importProject,
  EXTERNAL_SYMBOL_KEY,
  EXTERNAL_SYMBOLS_FEATURE,
  validateProject,
} from '@koxora/project';
import {
  applyEdit,
  assertEditableElement,
  buildScene,
  anchorPoint,
  connectionPortsForNode,
  externalIconNames,
  externalLibraries,
  externalLibrary,
  isDrawing,
  isShapeKind,
  shapeKinds,
  shapeRegistry,
  transferToProject,
} from './index';
import { iconContour, iconPortDirections } from './icon-contour';

const geometry = { x: 0, y: 0, width: 96, height: 96, rotation: 0 };
const ports = (kind: string) => connectionPortsForNode({ kind, geometry });
const now = '2026-12-18T00:00:00.000Z';
const id = () => crypto.randomUUID();

describe('external symbol libraries', () => {
  it('keeps stable provider IDs, notices and both complete Iconoir groups outside the default ribbon', () => {
    expect(externalLibraries).toHaveLength(17);
    expect(externalLibrary['iconoir-regular']).toHaveLength(1383);
    expect(externalLibrary['iconoir-solid']).toHaveLength(288);
    const icons = externalLibraries.flatMap((key) => externalLibrary[key]);
    expect(icons).toHaveLength(21819);
    expect(externalIconNames.size).toBe(icons.length);
    expect(
      icons.every(
        (key) =>
          isShapeKind(key) &&
          !isDrawing(key) &&
          Object.hasOwn(shapeRegistry, key),
      ),
    ).toBe(true);
    expect(shapeKinds.some((key) => externalIconNames.has(key))).toBe(false);
    expect(isShapeKind('icon-iconoir-regular-unknown')).toBe(false);
    for (const provider of externalLibraries) {
      const file = provider.startsWith('iconoir-') ? 'iconoir' : provider;
      expect(
        readFileSync(
          new URL(
            '../../../apps/studio-web/public/licenses/' + file + '.txt',
            import.meta.url,
          ),
          'utf8',
        ).length,
      ).toBeGreaterThan(800);
      const paint = shapeRegistry[externalLibrary[provider][0]].paint!;
      expect(paint.layersOnly).toBe(true);
      for (const layer of paint.layers(96, 96, paint.appearance))
        expect(layer.d).toMatch(/^M[MLQCZ0-9. e-]+$/);
    }
  });
  it('offers distinct anchors on the drawing and respects scaling, rotation and reflection', () => {
    const minus = ports('icon-iconoir-regular-minus');
    expect(minus.map((p) => p.point)).toEqual([
      { x: 72, y: 48 },
      { x: 24, y: 48 },
    ]);
    const kind = 'icon-iconoir-regular-heart';
    const heart = ports(kind);
    expect(
      heart.every(({ point: { x, y } }) => x > 0 && x < 96 && y > 0 && y < 96),
    ).toBe(true);
    const { anchor, point } = heart[0];
    const changed = {
      ...geometry,
      width: 288,
      height: 120,
      rotation: 90,
      flipY: true,
    };
    const projected = anchorPoint(
      { kind, geometry: changed },
      { x: 12, y: 12 },
      anchor,
    );
    expect(projected.x).toBeCloseTo(144 + ((point.y - 48) * 120) / 96);
    expect(projected.y).toBeCloseTo(60 + (point.x - 48) * 3);
    expect(
      connectionPortsForNode({ kind, geometry: changed }).length,
    ).toBeGreaterThan(heart.length);
    expect(ports('arrow')).toEqual([]);
    expect(
      ports('icon-iconoir-regular-arrow-down-right').length,
    ).toBeGreaterThan(0);
  });
  it('uses the tips of a cross and avoids spaces between dashes on stretched paths', () => {
    const cross = iconContour([{ d: 'M2 2L22 22M2 22L22 2' }]);
    const points = iconPortDirections(cross)(96, 96).map((p) => cross(p, 1, 1));
    expect(points).toHaveLength(4);
    for (const p of points) {
      expect(Math.abs(p.x - 0.5)).toBeCloseTo(10 / 24);
      expect(Math.abs(p.y - 0.5)).toBeCloseTo(10 / 24);
    }
    const dashed = iconContour([{ d: 'M2 12L22 12', dash: [2, 3] }]);
    expect(dashed({ x: 240, y: 48 }, 240, 96).x).toBeCloseTo(208);
    expect(dashed({ x: 96, y: 48 }, 96, 96).x).toBeCloseTo(76);
  });
  it('round-trips an arrow symbol as a node, preserves its marker in transfers and protects unknown versions', async () => {
    const project = createProject('Source', id, now);
    const document = project.documents[0],
      page = document.pages[0];
    const kind = 'icon-iconoir-regular-arrow-down-right';
    const result = applyEdit(
      project,
      document.id,
      page.id,
      {
        type: 'insert',
        id: id(),
        kind,
        layerId: page.layers[0].id,
        position: { x: 200, y: 200 },
      },
      now,
    );
    const reopened = await importProject(await exportProject(result));
    expect(reopened.manifest.requiredFeatures).toContain(
      EXTERNAL_SYMBOLS_FEATURE,
    );
    const saved = reopened.documents[0].pages[0];
    expect(saved.connections).toHaveLength(0);
    expect(saved.nodes[0].kind).toBe(kind);
    expect(buildScene(saved, []).nodes[0].editable).toBe(true);
    const unmarked = structuredClone(reopened);
    unmarked.manifest.requiredFeatures =
      unmarked.manifest.requiredFeatures.filter(
        (key) => key !== EXTERNAL_SYMBOLS_FEATURE,
      );
    expect(() => validateProject(unmarked)).toThrow();
    const target = createProject('Target', id, now);
    const moved = transferToProject(
      reopened,
      target,
      { kind: 'document', id: document.id },
      { page: 'Page', document: 'Document' },
      id,
      now,
    );
    expect(moved.destination.manifest.requiredFeatures).toContain(
      EXTERNAL_SYMBOLS_FEATURE,
    );
    for (const future of [true, false]) {
      const node = saved.nodes[0];
      if (future) node.extensions[EXTERNAL_SYMBOL_KEY] = { version: 2 };
      else delete node.extensions[EXTERNAL_SYMBOL_KEY];
      expect(() => assertEditableElement(node)).toThrow();
      const scene = buildScene(saved, []);
      expect(scene.nodes[0].editable).toBe(false);
      expect(scene.nodes[0].kind).not.toBe(kind);
    }
  });
});
