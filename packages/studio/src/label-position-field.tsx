import {
  resolveAppearance,
  supportsLabelPosition,
  type EditCommand,
} from '@koxora/editor-core';
import { translate } from '@koxora/i18n';
import type { Connection, Node, Style } from '@koxora/project';

const positions = ['above', 'center', 'below'] as const;

export function LabelPositionField({
  item,
  styles,
  locale,
  onApply,
  disabled,
}: {
  item: Node | Connection;
  styles: Style[];
  locale: string;
  onApply: (command: EditCommand) => void;
  disabled?: boolean;
}) {
  if (typeof item.kind !== 'string' || !supportsLabelPosition(item.kind))
    return null;
  return (
    <div className="element-fields label-position-field">
      <label>
        {translate(locale, 'text.labelPosition')}
        <select
          disabled={disabled}
          value={resolveAppearance(item, styles).labelPosition}
          onChange={(event) => {
            const labelPosition = positions.find(
              (option) => option === event.currentTarget.value,
            );
            if (labelPosition)
              onApply({
                type: 'format',
                ids: [item.id],
                patch: { labelPosition },
              });
          }}
        >
          {positions.map((position) => (
            <option key={position} value={position}>
              {translate(locale, `text.labelPosition.${position}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
