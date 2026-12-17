import { useId, useLayoutEffect, useRef } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { interfacePalettes, type InterfacePalette } from './preferences';

export interface PaletteControl {
  saved: InterfacePalette;
  preview: InterfacePalette | null;
  onPreview: (palette: InterfacePalette | null) => void;
  onApply: (palette: InterfacePalette) => void;
  storageFailed: boolean;
}

export function InterfacePalettePicker({
  locale,
  control: { saved, preview, onPreview, onApply, storageFailed },
}: {
  locale: string;
  control: PaletteControl;
}) {
  const name = useId();
  const hint = useId();
  const selected = preview ?? saved;
  const changed = selected !== saved;
  const group = useRef<HTMLFieldSetElement>(null);
  const t = (key: MessageKey) => translate(locale, key);

  // Closing the dialog and leaving General both discard an uncommitted preview.
  useLayoutEffect(() => () => onPreview(null), [onPreview]);

  function returnFocus(value: InterfacePalette) {
    group.current
      ?.querySelector<HTMLInputElement>(`input[value="${value}"]`)
      ?.focus();
  }
  return (
    <fieldset
      ref={group}
      className="interface-palettes"
      aria-describedby={hint}
    >
      <legend>{t('palette.label')}</legend>
      <p className="settings-note" id={hint}>
        {t('palette.hint')}
      </p>
      <div className="interface-palette-grid">
        {interfacePalettes.map((palette) => (
          <label key={palette}>
            <input
              type="radio"
              name={name}
              value={palette}
              checked={selected === palette}
              onChange={() => onPreview(palette === saved ? null : palette)}
            />
            <span>{t(`palette.${palette}`)}</span>
            <span
              className="palette-sample"
              data-palette={palette}
              aria-hidden="true"
            />
          </label>
        ))}
      </div>
      <div className="palette-actions">
        <button
          type="button"
          className="button primary"
          disabled={!changed}
          onClick={() => {
            onApply(selected);
            returnFocus(selected);
          }}
        >
          {t('palette.apply')}
        </button>
        <button
          type="button"
          className="button"
          disabled={!changed}
          onClick={() => {
            onPreview(null);
            returnFocus(saved);
          }}
        >
          {t('palette.cancel')}
        </button>
        <button
          type="button"
          className="button"
          disabled={selected === 'classic'}
          onClick={() => {
            onPreview(saved === 'classic' ? null : 'classic');
            returnFocus('classic');
          }}
        >
          {t('palette.reset')}
        </button>
      </div>
      <p className="settings-note" role="status">
        {changed
          ? t('palette.preview')
          : storageFailed
            ? t('storage.unavailable')
            : null}
      </p>
    </fieldset>
  );
}
