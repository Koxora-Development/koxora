import {
  appearanceResolver,
  DEFAULT_APPEARANCE,
  supportsDeviceStyle,
  type EditCommand,
} from '@koxora/editor-core';
import { translate } from '@koxora/i18n';
import type { Node, Style } from '@koxora/project';
import './fill-field.css';

export function FillField({
  nodes,
  styles,
  locale,
  onApply,
}: {
  nodes: Node[];
  styles: Style[];
  locale: string;
  onApply: (command: EditCommand, field?: string) => void;
}) {
  const targets = nodes.filter(
    ({ kind }) => !['text', 'freehand', 'line', 'arrow'].includes(kind),
  );
  if (!targets.length) return null;
  const appearance = appearanceResolver(styles);
  const fills = targets.map((node) => ({
    id: node.id,
    fill: appearance(node).fill.toLowerCase(),
    device: supportsDeviceStyle(node.kind),
  }));
  const mixed = fills.some(({ fill }) => fill !== fills[0].fill);
  const color = mixed ? undefined : fills[0].fill;
  // Isometric devices retain their own color when switched to Outline.
  const shapes = fills.filter(({ device }) => !device);
  const empty = shapes.filter(({ fill }) => fill === 'none').length;
  const allEmpty = empty === shapes.length;
  const label = translate(locale, 'diagram.fill');
  const noFill = translate(locale, 'diagram.noFill');
  return (
    <div className="shape-fill-field">
      <label>
        {label}
        <span className="fill-swatch" data-empty={color === 'none'}>
          <input
            type="color"
            aria-label={label}
            aria-description={color === 'none' ? noFill : undefined}
            value={color?.startsWith('#') ? color : DEFAULT_APPEARANCE.fill}
            onChange={(event) =>
              onApply(
                {
                  type: 'format',
                  ids: fills.map(({ id }) => id),
                  patch: { fill: event.target.value },
                },
                'style:fill',
              )
            }
          />
        </span>
      </label>
      {shapes.length > 0 && (
        <button
          type="button"
          className="button compact"
          aria-pressed={empty && !allEmpty ? 'mixed' : allEmpty}
          onClick={() =>
            onApply({
              type: 'format',
              ids: shapes.map(({ id }) => id),
              patch: { fill: allEmpty ? DEFAULT_APPEARANCE.fill : 'none' },
            })
          }
        >
          {noFill}
        </button>
      )}
      {mixed && (
        <span className="mixed-value">{translate(locale, 'format.mixed')}</span>
      )}
    </div>
  );
}
