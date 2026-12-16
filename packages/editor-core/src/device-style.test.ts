import { describe, expect, it } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  type Project,
} from '@koxora/project';
import {
  applyEdit,
  ELEMENT_KEY,
  isometricDeviceKinds,
  RICH_TEXT_KEY,
  readAppearance,
  resolveAppearance,
  richTextJson,
  shapeRegistry,
  supportsDeviceStyle,
  type Appearance,
  type ShapeKind,
} from './index';

const now = '2026-12-16T12:00:00.000Z';

function fixture(...kinds: ShapeKind[]) {
  const project = createProject('Devices', () => crypto.randomUUID(), now);
  const document = project.documents[0];
  const page = document.pages[0];
  const populated = kinds.reduce(
    (current, kind) =>
      applyEdit(
        current,
        document.id,
        page.id,
        {
          type: 'insert',
          id: crypto.randomUUID(),
          kind,
          position: { x: 120, y: 120 },
          layerId: page.layers[0].id,
          text: 'Node',
        },
        now,
      ),
    project,
  );
  return {
    project: populated,
    page: populated.documents[0].pages[0],
    update(current: Project, ids: string[], patch: Partial<Appearance>) {
      return applyEdit(
        current,
        document.id,
        page.id,
        { type: 'format', ids, patch },
        now,
      );
    },
  };
}

describe('isometric device appearance', () => {
  it('round-trips the mode while keeping custom colors and the existing label', async () => {
    const { project, page, update } = fixture('isometric-server');
    const node = page.nodes[0];
    const fill = '#a34580';
    const stroke = '#1c344c';
    const label = richTextJson({
      version: 1,
      paragraphs: [
        {
          align: 'left',
          runs: [{ text: 'Node', style: { fontSize: 32, fontFamily: 'mono' } }],
        },
      ],
    });
    node.extensions[RICH_TEXT_KEY] = label;
    node.extensions[ELEMENT_KEY] = {
      version: 1,
      style: { fill, stroke, labelPosition: 'below', future: 'keep' },
    };
    expect(resolveAppearance(node).deviceStyle).toBe('color');

    const outlined = update(project, [node.id], { deviceStyle: 'outline' });
    const reopened = await importProject(await exportProject(outlined));
    const stored = reopened.documents[0].pages[0].nodes[0];
    expect(stored.id).toBe(node.id);
    expect(stored.extensions[RICH_TEXT_KEY]).toEqual(label);
    expect(stored.extensions[ELEMENT_KEY]).toEqual({
      version: 1,
      style: {
        fill,
        stroke,
        labelPosition: 'below',
        future: 'keep',
        deviceStyle: 'outline',
      },
    });

    const restored = update(reopened, [stored.id], { deviceStyle: 'color' });
    expect(resolveAppearance(restored.documents[0].pages[0].nodes[0])).toEqual(
      resolveAppearance(node),
    );
  });

  it.each(isometricDeviceKinds)(
    'renders %s with its selected paint mode',
    (kind) => {
      expect(supportsDeviceStyle(kind)).toBe(true);
      const { width, height, paint } = shapeRegistry[kind];
      const appearance = { fill: '#a34580', stroke: '#1c344c' };
      const colored = paint!.layers(width, height, {
        ...appearance,
        deviceStyle: 'color',
      });
      const outlined = paint!.layers(width, height, {
        ...appearance,
        deviceStyle: 'outline',
      });
      expect(colored.some(({ fill }) => fill !== 'none')).toBe(true);
      expect(colored).not.toEqual(
        paint!.layers(width, height, paint!.appearance),
      );
      expect(outlined).toHaveLength(1);
      expect(outlined[0]).toMatchObject({
        fill: 'none',
        stroke: appearance.stroke,
      });
      expect(outlined).toEqual(
        paint!.layers(width, height, {
          fill: 'none',
          stroke: appearance.stroke,
        }),
      );
    },
  );

  it('skips unrelated kinds and uses a safe default for an unknown mode', () => {
    const { project, page, update } = fixture(
      'isometric-rack',
      'tabler-server',
      'rectangle',
    );
    const [rack, tabler, rectangle] = page.nodes;
    expect(supportsDeviceStyle(tabler.kind)).toBe(false);
    expect(supportsDeviceStyle(rectangle.kind)).toBe(false);
    expect(readAppearance({ deviceStyle: 'future' }).deviceStyle).toBe('color');
    expect(() =>
      update(project, [rack.id], { deviceStyle: 'future' as never }),
    ).toThrow('invalid');

    const next = update(project, [rack.id, tabler.id, rectangle.id], {
      deviceStyle: 'outline',
    });
    const [nextRack, nextTabler, nextRectangle] =
      next.documents[0].pages[0].nodes;
    expect(resolveAppearance(nextRack).deviceStyle).toBe('outline');
    expect(nextTabler).toEqual(tabler);
    expect(nextRectangle).toEqual(rectangle);
  });
});
