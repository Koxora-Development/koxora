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
  presetDefaults,
  type PersonalPalette,
} from './interface-colors';

import {
  effectivePalette,
  selectedTheme,
  themeName,
  installedThemes,
  samePalette,
  tunePreset,
} from './palette-library';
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
  const draft = preview ?? saved;
  const themes = installedThemes(saved);
  const pending = installedThemes(draft);
  const selected = draft.palette;
  const marketplace = selected === 'marketplace';
  const preset =
    selected === 'custom' || selected === 'marketplace' ? undefined : selected;
  const draftTheme = selectedTheme(draft);
  const selectedIndex = pending.findIndex(
    (item) => item.original === draftTheme?.original,
  );
  const selectedKey = marketplace ? 'marketplace-' + selectedIndex : selected;
  const savedTheme = selectedTheme(saved);
  const savedKey =
    saved.palette === 'marketplace'
      ? 'marketplace-' +
        themes.findIndex((item) => item.original === savedTheme?.original)
      : saved.palette;
  const original = pending[selectedIndex]?.original;
  const defaults = preset
    ? presetDefaults(preset)
    : marketplace && original
      ? original
      : personalDefaults;
  const custom = effectivePalette(draft) ?? defaults;
  const normalized = readPersonalPalette(custom);
  const changed =
    selectedKey !== savedKey ||
    !samePalette(normalized, effectivePalette(saved) ?? defaults);
  const choices = [
    ...interfacePalettes.map((palette) => ({
      key: palette as string,
      theme: undefined,
      palette,
      design: effectivePalette({ ...draft, palette }),
    })),
    ...pending.map((theme, index) => ({
      key: 'marketplace-' + index,
      palette: 'marketplace' as const,
      design: theme.current,
      theme,
    })),
  ];
  function update(value: PersonalPalette, base: PaletteChoice): PaletteChoice {
    if (selected === 'marketplace') {
      return {
        palette: selected,
        marketplacePalette: value,
        marketplaceSource: original,
        installedThemes: installedThemes(base).map((theme, index) =>
          index === selectedIndex ? { ...theme, current: value } : theme,
        ),
      };
    }
    if (selected === 'custom')
      return { palette: selected, customPalette: value };
    return tunePreset(base, selected, value);
  }
  function edit(changes: Partial<PersonalPalette>) {
    onPreview({ ...draft, ...update({ ...custom, ...changes }, draft) });
  }
  function choose(palette: InterfacePalette, theme?: (typeof pending)[number]) {
    setInvalid(false);
    onPreview({
      ...draft,
      palette,
      ...(theme && {
        marketplacePalette: theme.current,
        marketplaceSource: theme.original,
      }),
    });
  }
  const group = useRef<HTMLFieldSetElement>(null);
  const t = (key: MessageKey) => translate(locale, key);

  // Closing the dialog and leaving Appearance both discard an uncommitted preview.
  useLayoutEffect(() => () => onPreview(null), [onPreview]);

  function returnFocus(value: string) {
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
        {choices.map(({ key, palette, design, theme }) => (
          <label key={key}>
            <input
              type="radio"
              name={name}
              value={key}
              checked={selectedKey === key}
              onChange={() => choose(palette, theme)}
            />
            <span>
              {palette === 'marketplace'
                ? themeName(pending, theme)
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
              data-tuned={design ? '' : undefined}
              style={paletteVariables(palette, design, dark) as CSSProperties}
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
        </div>
      )}
      <div className="palette-actions">
        <button
          type="button"
          className="button primary"
          disabled={!changed || invalid || !normalized}
          onClick={() => {
            if (!normalized) return;
            onApply(update(normalized, saved));
            returnFocus(selectedKey);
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
            returnFocus(savedKey);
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
      <PaletteDetails
        key={selectedKey + '-' + revision}
        locale={locale}
        custom={custom}
        preset={preset}
        original={marketplace ? original : undefined}
        dark={dark}
        edit={edit}
        onInvalid={setInvalid}
      />
      {(preset || marketplace) && !samePalette(normalized, defaults) && (
        <button
          className="button"
          type="button"
          onClick={() => {
            setInvalid(false);
            resetFields((v) => v + 1);
            onPreview({ ...draft, ...update(defaults, draft) });
          }}
        >
          {t('palette.restore')}
        </button>
      )}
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
