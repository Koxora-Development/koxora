import {
  useId,
  useLayoutEffect,
  useState,
  useRef,
  type CSSProperties,
} from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  interfacePalettes,
  type InterfacePalette,
  type PaletteChoice,
} from './preferences';

import {
  readPersonalPalette,
  paletteVariables,
  personalDefaults,
  type PersonalPalette,
} from './interface-colors';

import { PaletteDetails } from './palette-details';

export interface PaletteControl {
  saved: PaletteChoice;
  preview: PaletteChoice | null;
  dark: boolean;
  onPreview: (palette: PaletteChoice | null) => void;
  onApply: (palette: PaletteChoice) => void;
  storageFailed: boolean;
}

export function InterfacePalettePicker({
  locale,
  control: { saved, preview, dark, onPreview, onApply, storageFailed },
}: {
  locale: string;
  control: PaletteControl;
}) {
  const name = useId();
  const [invalid, setInvalid] = useState(false);
  const [revision, resetFields] = useState(0);
  const hint = useId();
  const choices: readonly InterfacePalette[] = saved.marketplacePalette
    ? [...interfacePalettes, 'marketplace']
    : interfacePalettes;
  const selected = preview?.palette ?? saved.palette;
  const personal =
    preview?.customPalette ?? saved.customPalette ?? personalDefaults;
  const installed = preview?.marketplacePalette ?? saved.marketplacePalette;
  const marketplace = selected === 'marketplace';
  const custom = marketplace && installed ? installed : personal;
  const baseline = marketplace
    ? saved.marketplacePalette
    : (saved.customPalette ?? personalDefaults);
  // Normalize field order before comparing. The preferences guard also
  // compares the last stored value to detect concurrent palette changes.
  const normalized = readPersonalPalette(custom);
  const edited = JSON.stringify(normalized) !== JSON.stringify(baseline);
  const changed =
    selected !== saved.palette ||
    ((marketplace || selected === 'custom') && edited);
  function edit(changes: Partial<PersonalPalette>) {
    const next = { ...custom, ...changes };
    onPreview({
      palette: selected,
      customPalette: marketplace ? personal : next,
      marketplacePalette: marketplace ? next : installed,
    });
  }
  function choose(palette: InterfacePalette) {
    setInvalid(false);
    onPreview({
      palette,
      customPalette: personal,
      marketplacePalette: installed,
    });
  }
  const group = useRef<HTMLFieldSetElement>(null);
  const t = (key: MessageKey) => translate(locale, key);

  // Closing the dialog and leaving Appearance both discard an uncommitted preview.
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
        {choices.map((palette) => (
          <label key={palette}>
            <input
              type="radio"
              name={name}
              value={palette}
              checked={selected === palette}
              onChange={() => choose(palette)}
            />
            <span>
              {palette === 'marketplace'
                ? saved.marketplacePalette?.name
                : t(`palette.${palette}`)}
              {palette === 'custom' && saved.customPalette?.name && (
                <small className="personal-name">
                  {saved.customPalette.name}
                </small>
              )}
            </span>
            <span
              className="palette-sample"
              data-palette={palette}
              style={
                paletteVariables(
                  palette,
                  palette === 'marketplace' ? installed : personal,
                  dark,
                ) as CSSProperties
              }
              aria-hidden="true"
            />
          </label>
        ))}
      </div>
      {(selected === 'custom' || marketplace) && (
        <div className="personal-palette">
          {!marketplace && (
            <label className="personal-palette-name">
              {t('palette.customName')}
              <input
                type="text"
                maxLength={40}
                value={custom.name}
                onChange={(event) => edit({ name: event.target.value })}
              />
            </label>
          )}
          {(['accent', 'surface'] as const).map((field) => (
            <label key={field} className="personal-color">
              <input
                type="color"
                value={custom[field]}
                onChange={(event) => edit({ [field]: event.target.value })}
              />
              <span>
                {t(
                  field === 'accent'
                    ? 'palette.accentColor'
                    : 'palette.surfaceColor',
                )}
                <small aria-hidden="true">{custom[field].toUpperCase()}</small>
              </span>
            </label>
          ))}
          {(['brightness', 'contrast'] as const).map((field) => (
            <label key={field} className="personal-range">
              <span>
                {t(
                  field === 'brightness'
                    ? 'palette.brightness'
                    : 'palette.strength',
                )}
              </span>
              <span aria-hidden="true">{custom[field]}%</span>
              <input
                type="range"
                min={0}
                max={100}
                value={custom[field]}
                aria-valuetext={custom[field] + '%'}
                onChange={(event) =>
                  edit({ [field]: event.target.valueAsNumber })
                }
              />
            </label>
          ))}
          <p className="settings-note">{t('palette.customHint')}</p>
          <PaletteDetails
            key={selected + '-' + revision}
            locale={locale}
            custom={custom}
            dark={dark}
            edit={edit}
            onInvalid={setInvalid}
          />
        </div>
      )}
      <div className="palette-actions">
        <button
          type="button"
          className="button primary"
          disabled={!changed || invalid || !normalized}
          onClick={() => {
            onApply(
              marketplace
                ? { palette: selected, marketplacePalette: normalized }
                : selected === 'custom'
                  ? { palette: selected, customPalette: normalized }
                  : { palette: selected },
            );
            returnFocus(selected);
          }}
        >
          {t('palette.apply')}
        </button>
        <button
          type="button"
          className="button"
          disabled={!changed && !invalid && !preview}
          onClick={() => {
            setInvalid(false);
            resetFields((value) => value + 1);
            onPreview(null);
            returnFocus(saved.palette);
          }}
        >
          {t('palette.cancel')}
        </button>
        <button
          type="button"
          className="button"
          disabled={selected === 'classic'}
          onClick={() => {
            choose('classic');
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
