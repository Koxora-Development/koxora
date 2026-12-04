import { createProject } from '@koxora/project';
import { describe, expect, it } from 'vitest';
import {
  diagramExportSize,
  planDiagramExport,
  type DiagramExportPlan,
} from './diagram-export';

function imagePlan(width: number, height: number): DiagramExportPlan {
  return {
    title: 'Export',
    bounds: { x: -24, y: -24, width, height },
    elementCount: 1,
    warnings: [],
    scene: { nodes: [], connections: [], bounds: null },
  };
}

describe('page image bounds', () => {
  it.each(['png', 'jpeg'] as const)(
    'offers SVG above the %s axis limit',
    (format) => {
      const plan = imagePlan(9_000, 200);
      expect(diagramExportSize(plan, 1, 'svg')).toEqual({
        width: 9_000,
        height: 200,
      });
      expect(() => diagramExportSize(plan, 1, format)).toThrow(
        expect.objectContaining({ code: 'limit' }),
      );
    },
  );

  it.each(['png', 'jpeg'] as const)(
    'applies the %s pixel budget after scaling',
    (format) => {
      const plan = imagePlan(2_000, 2_000);
      expect(diagramExportSize(plan, 2, format)).toEqual({
        width: 4_000,
        height: 4_000,
      });
      expect(() => diagramExportSize(plan, 3, format)).toThrow(
        expect.objectContaining({ code: 'limit' }),
      );
    },
  );

  it('reports an empty page before creating export bytes', () => {
    const project = createProject(
      'Export',
      () => crypto.randomUUID(),
      new Date().toISOString(),
    );
    expect(() =>
      planDiagramExport(project.documents[0].pages[0], [], []),
    ).toThrow(expect.objectContaining({ code: 'empty' }));
  });
});
