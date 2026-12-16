import { describe, expect, it } from 'vitest';
import { createProject, exportProject, importProject } from '@koxora/project';
import {
  applyEdit,
  buildScene,
  ELEMENT_KEY,
  pickNode,
  readRichText,
  RICH_TEXT_KEY,
  richTextJson,
  transformScene,
  visibleScene,
  type LabelPosition,
  type RichText,
} from './index';

const now = '2026-12-16T12:00:00.000Z';

function fixture(kind = 'isometric-server') {
  const project = createProject(
    'Positioned labels',
    () => crypto.randomUUID(),
    now,
  );
  const document = project.documents[0];
  const page = document.pages[0];
  const node = {
    id: crypto.randomUUID(),
    kind,
    layerId: page.layers[0].id,
    geometry: { x: 150, y: 200, width: 70, height: 110, rotation: 0 },
    content: { text: 'Main service\nRoom SW1' },
    metadata: {},
    assetIds: [],
    dataBindings: [],
    extensions: {
      [ELEMENT_KEY]: {
        version: 1,
        style: { 'org.example.future': 'retained' },
      },
    },
  };
  page.nodes = [node];
  const setPosition = (labelPosition: LabelPosition) =>
    applyEdit(
      project,
      document.id,
      page.id,
      {
        type: 'format',
        ids: [node.id],
        patch: { labelPosition },
      },
      now,
    );
  return { page, node, setPosition };
}

describe('shape label positions', () => {
  it('keeps existing labels centered and round-trips the chosen position with rich text', async () => {
    const { node, page, setPosition } = fixture();
    const rich: RichText = {
      version: 1,
      paragraphs: [
        {
          align: 'center',
          runs: [
            {
              text: 'Main service',
              style: { fontSize: 48, fontFamily: 'mono' },
            },
          ],
        },
        { align: 'center', runs: [{ text: 'Room SW1', style: {} }] },
      ],
    };
    page.nodes[0].extensions[RICH_TEXT_KEY] = richTextJson(rich);
    const legacy = buildScene(page).nodes[0];
    expect(legacy.style.labelPosition).toBe('center');
    expect(legacy.externalLabelBox).toBeUndefined();

    const changed = setPosition('above');
    const reopened = await importProject(await exportProject(changed));
    const reopenedPage = reopened.documents[0].pages[0];
    expect(reopenedPage.nodes[0].id).toBe(node.id);
    expect(reopenedPage.nodes[0].extensions[ELEMENT_KEY]).toEqual({
      version: 1,
      style: { 'org.example.future': 'retained', labelPosition: 'above' },
    });
    expect(readRichText(reopenedPage.nodes[0])).toEqual(rich);
    const scene = buildScene(reopenedPage);
    expect(scene.nodes[0].externalLabelBox?.height).toBeGreaterThan(80);
    expect(scene.nodes[0].bounds).toEqual(legacy.bounds);
    expect(scene.bounds).toEqual(scene.nodes[0].visualBounds);
  });

  it('frames and keeps an external label visible through rotation and reflection', () => {
    const { node, setPosition } = fixture();
    const page = setPosition('below').documents[0].pages[0];
    const scene = buildScene(page);
    const state = {
      ...node.geometry,
      x: -420,
      rotation: 90,
      flipX: true,
      flipY: true,
    };
    const preview = transformScene(scene, page, { [node.id]: state });
    const moved = preview.nodes[0];
    const box = moved.externalLabelBox!;
    expect(box.x + box.width / 2).toBeCloseTo(state.x + state.width / 2);
    expect(box.y).toBeGreaterThan(moved.bounds.y + moved.bounds.height);
    expect(visibleScene(preview, box).nodes).toEqual([moved]);
    expect(
      pickNode(preview, { x: box.x + box.width / 2, y: box.y + 1 }),
    ).toBeUndefined();
  });

  it('ignores external placement on dedicated text and omits bounds for blank labels', () => {
    const text = fixture('text');
    const updatedText = setBelow(text);
    expect(updatedText.style.labelPosition).toBe('center');
    expect(updatedText.externalLabelBox).toBeUndefined();

    const empty = fixture();
    empty.node.content.text = ' ';
    const updatedEmpty = setBelow(empty);
    expect(updatedEmpty.style.labelPosition).toBe('below');
    expect(updatedEmpty.externalLabelBox).toBeUndefined();
    expect(updatedEmpty.visualBounds).toBeUndefined();
  });
});

function setBelow({ setPosition }: ReturnType<typeof fixture>) {
  return buildScene(setPosition('below').documents[0].pages[0]).nodes[0];
}
