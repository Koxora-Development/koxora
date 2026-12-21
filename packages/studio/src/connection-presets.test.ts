import { expect, it } from 'vitest';
import { createProject, exportProject, importProject } from '@koxora/project';
import {
  applyEdit,
  buildScene,
  connectionError,
  connectionPortsForNode,
  DEFAULT_CONNECTION,
  isDrawing,
  isSwimlane,
  readConnection,
  shapeKinds,
} from '@koxora/editor-core';
import { applyConnectionPreset, connectionPresets } from './connection-presets';

const now = '2026-12-20T12:00:00.000Z';
const id = () => crypto.randomUUID();
const attachable = shapeKinds.filter(
  (kind) => !isDrawing(kind) && !isSwimlane(kind),
);

it.each(attachable)(
  'allows every connector preset at either end of %s',
  (kind) => {
    let project = createProject('Connections', id, now);
    const doc = project.documents[0],
      sheet = doc.pages[0],
      layerId = sheet.layers[0].id;
    for (const [shape, x] of [
      [kind, -260],
      ['rectangle', 260],
    ] as const) {
      project = applyEdit(
        project,
        doc.id,
        sheet.id,
        {
          type: 'insert',
          id: id(),
          layerId,
          kind: shape,
          position: { x, y: 0 },
        },
        now,
      );
    }
    const page = project.documents[0].pages[0];
    const [a, b] = buildScene(page).nodes;
    for (const [start, end] of [
      [a, b],
      [b, a],
    ]) {
      const sourceAnchor = connectionPortsForNode(start)[0]?.anchor;
      const targetAnchor = connectionPortsForNode(end)[0]?.anchor;
      expect(sourceAnchor).toBeDefined();
      expect(targetAnchor).toBeDefined();
      for (const preset of connectionPresets) {
        const options = applyConnectionPreset(
          { ...DEFAULT_CONNECTION, sourceAnchor, targetAnchor },
          preset,
        );
        const next = applyEdit(
          project,
          doc.id,
          sheet.id,
          {
            type: 'connect',
            id: id(),
            sourceId: start.id,
            targetId: end.id,
            layerId,
            options,
          },
          now,
        );
        const linked = next.documents[0].pages[0];
        expect(
          connectionError(linked, start.id, end.id, layerId, options),
          preset.id,
        ).toBe('duplicate');
        const path = buildScene(linked).connections[0];
        expect(
          path?.points.every(
            (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
          ),
          preset.id,
        ).toBe(true);
      }
    }
  },
);

it('keeps parallel paths, ports and physical markers through a project round trip', async () => {
  let project = createProject('Parallel paths', id, now);
  const doc = project.documents[0],
    sheet = doc.pages[0],
    layerId = sheet.layers[0].id;
  const sourceId = id(),
    targetId = id();
  for (const [key, x] of [
    [sourceId, -200],
    [targetId, 200],
  ] as const)
    project = applyEdit(
      project,
      doc.id,
      sheet.id,
      {
        type: 'insert',
        id: key,
        layerId,
        kind: 'rectangle',
        position: { x, y: 0 },
      },
      now,
    );
  const sourceAnchor = { x: 1, y: 0.25 },
    targetAnchor = { x: 0, y: 0.75 };
  const options = { ...DEFAULT_CONNECTION, sourceAnchor, targetAnchor };
  for (const preset of connectionPresets) {
    project = applyEdit(
      project,
      doc.id,
      sheet.id,
      {
        type: 'connect',
        id: id(),
        sourceId,
        targetId,
        layerId,
        options: applyConnectionPreset(options, preset),
      },
      now,
    );
  }
  const saved = await importProject(await exportProject(project));
  const page = saved.documents[0].pages[0];
  expect(page.connections).toHaveLength(connectionPresets.length);
  // The same points remain usable after the first path has been bent.
  const path = [
    { x: 22, y: 90 },
    { x: 80, y: 125 },
  ];
  const bent = {
    ...page,
    connections: page.connections.map((edge) => ({ ...edge, waypoints: path })),
  };
  expect(
    connectionError(bent, sourceId, targetId, layerId, options),
  ).toBeNull();
  expect(
    connectionError(bent, sourceId, targetId, layerId, options, path),
  ).toBe('duplicate');
  expect(
    connectionError(
      bent,
      targetId,
      sourceId,
      layerId,
      {
        ...options,
        sourceAnchor: targetAnchor,
        targetAnchor: sourceAnchor,
        arrow: false,
        startArrow: true,
      },
      [...path].reverse(),
    ),
  ).toBe('duplicate');
  for (const edge of page.connections) {
    const current = readConnection(edge);
    const reverse = {
      ...current,
      sourceAnchor: { y: 0.75, x: 0 },
      targetAnchor: sourceAnchor,
      arrow: current.startArrow ?? false,
      startArrow: current.arrow,
      sourceMarker: current.targetMarker,
      targetMarker: current.sourceMarker,
    };
    expect(connectionError(page, targetId, sourceId, layerId, reverse)).toBe(
      'duplicate',
    );
    expect(
      connectionError(page, sourceId, targetId, layerId, {
        ...current,
        sourceAnchor: 'north',
      }),
    ).toBeNull();
  }
});
