import {
  sceneDisplayText,
  type DrawioReport,
  type Scene,
} from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';

import type { PreviewHighlight } from './diagram-live-preview';

// Use only the already converted, visible scene. Looking up raw source
// labels here would reveal hidden text and bypass the importer's allowlist.
export function reviewRows(
  changes: DrawioReport['changes'],
  scene: Scene,
  locale = 'en',
) {
  const visible = new Map(
    [...scene.nodes, ...scene.connections]
      .filter((item) => item.style.opacity > 0)
      .map((item) => [item.id, item]),
  );
  return changes.map(({ id, properties, elementId, device, lane }) => {
    const item = elementId ? visible.get(elementId) : undefined;
    const label = item
      ? sceneDisplayText(item).trim().replace(/\s+/gu, ' ')
      : '';
    const location: PreviewHighlight | undefined = item
      ? {
          id,
          bounds: ('visualBounds' in item && item.visualBounds) || item.bounds,
          ...('path' in item && {
            path: item.path,
            strokeWidth: item.style.strokeWidth,
            labelPoint: item.labelPoint,
          }),
        }
      : undefined;
    const kind =
      device ?? (lane && item && 'kind' in item ? item.kind : undefined);
    const symbol =
      item && kind ? translate(locale, ('shape.' + kind) as MessageKey) : '';
    return { id, label, properties, location, symbol };
  });
}

export function filterReviewRows(
  rows: ReturnType<typeof reviewRows>,
  query: string,
) {
  const normalize = (text: string) => text.normalize('NFC').toLowerCase();
  const term = normalize(query.trim());
  if (!term) return rows;
  return rows.filter(({ id, label, properties, symbol }) =>
    [id, label, symbol, ...properties].some((value) =>
      normalize(value).includes(term),
    ),
  );
}
