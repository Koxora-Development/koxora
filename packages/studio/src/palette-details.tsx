import { useId, useState, type CSSProperties } from 'react';
import { Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  overrideRoles,
  editorRoles,
  editorColors,
  resolvedPalette,
  type PaletteRole,
  type PersonalPalette,
} from './interface-colors';

// Example syntax stays valid regardless of the interface language.
const sample = {
  declaration: 'flowchart LR',
  start: '  A ',
  arrow: '-->',
  end: ' B',
};

export function PaletteDetails({
  locale,
  custom,
  dark,
  edit,
  onInvalid,
  preset,
  original,
}: {
  locale: string;
  custom: PersonalPalette;
  preset?: string;
  original?: PersonalPalette;
  dark: boolean;
  edit: (changes: Partial<PersonalPalette>) => void;
  onInvalid: (invalid: boolean) => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [mode, setMode] = useState<'light' | 'dark'>(dark ? 'dark' : 'light');
  // Keep incomplete text local. A preview or saved palette only ever sees
  // validated color values.
  const [drafts, setDrafts] = useState<Partial<Record<PaletteRole, string>>>(
    {},
  );
  const overrides = custom[mode];
  const [code, setCode] = useState(false);
  const colors = {
    ...resolvedPalette(custom, mode === 'dark', preset),
    ...editorColors(custom, mode === 'dark', preset),
  };
  const originalColors = original?.[mode];
  const pending = Object.keys(drafts).length > 0;
  const radius = custom.radius ?? 2;
  const id = useId();
  const radiusLabel = translate(locale, 'ink.eraserPixels', { size: radius });
  function update(role: PaletteRole, input?: string) {
    const next = { ...drafts };
    const value = input?.trim().replace(/^([a-f0-9]{6})$/i, '#$1');
    const invalid = value !== undefined && !/^#[a-f0-9]{6}$/i.test(value);
    if (invalid) next[role] = input;
    else delete next[role];
    setDrafts(next);
    onInvalid(Object.keys(next).length > 0);
    if (invalid) return;
    const updated = { ...overrides };
    if (value) updated[role] = value.toLowerCase();
    else if (originalColors?.[role]) updated[role] = originalColors[role];
    else delete updated[role];
    edit({ [mode]: Object.keys(updated).length ? updated : undefined });
  }
  return (
    <details className="palette-details">
      <summary>{t('palette.details')}</summary>
      <div className="palette-detail-body">
        <div className="palette-groups">
          <div
            className="palette-mode"
            role="group"
            aria-label={t('preferences.theme')}
          >
            {(['light', 'dark'] as const).map((value) => (
              <button
                type="button"
                className="button"
                key={value}
                aria-pressed={mode === value}
                disabled={value !== mode && pending}
                onClick={() => setMode(value)}
              >
                {t(`theme.${value}`)}
              </button>
            ))}
          </div>
          <div
            role="group"
            className="palette-mode"
            aria-label={t('palette.details')}
          >
            <button
              type="button"
              className="button"
              aria-pressed={!code}
              disabled={pending && code}
              onClick={() => setCode(false)}
            >
              {t('palette.interface')}
            </button>
            <button
              type="button"
              className="button"
              aria-pressed={code}
              disabled={pending && !code}
              onClick={() => setCode(true)}
            >
              {t('source.editor')}
            </button>
          </div>
        </div>
        {code ? (
          <code
            className="palette-editor-sample"
            dir="ltr"
            role="img"
            aria-label={t('palette.previewTitle')}
            style={{
              background: colors.editorBackground,
              color: colors.editorText,
            }}
          >
            <span style={{ color: colors.editorComment }}>
              {'%% ' + t('source.mermaid')}
            </span>
            <br />
            <span style={{ color: colors.editorKeyword }}>
              {sample.declaration}
            </span>
            <br />
            {sample.start}
            <span style={{ color: colors.editorSymbol }}>{sample.arrow}</span>
            <span style={{ borderRight: '2px solid ' + colors.editorCaret }}>
              {sample.end}
            </span>
          </code>
        ) : (
          <div
            role="img"
            aria-label={t('palette.previewTitle')}
            className="palette-miniature"
            style={
              {
                '--sample-radius': radius + 'px',
                ...Object.fromEntries(
                  overrideRoles.map((key) => ['--sample-' + key, colors[key]]),
                ),
              } as CSSProperties
            }
          >
            <div className="palette-mini-sidebar">
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="palette-mini-drawing">
              <span />
              <Icon name="arrow" />
              <span />
            </div>
          </div>
        )}
        <p className="settings-note">{t('palette.modeHint')}</p>
        <div className="palette-fields">
          {(code ? editorRoles : overrideRoles).map((role) => {
            const name = t(`palette.${role}`);
            const value = overrides?.[role] ?? colors[role];
            const invalid = drafts[role] !== undefined;
            const adjusted = colors[role].toLowerCase() !== value.toLowerCase();
            const reset = translate(locale, 'palette.resetColor', { name });
            const info = id + '-' + role;
            return (
              <div key={role} className="palette-role">
                <label htmlFor={info + '-picker'}>{name}</label>
                <div className="palette-role-fields">
                  <input
                    type="color"
                    id={info + '-picker'}
                    value={value}
                    onChange={(event) =>
                      update(role, event.currentTarget.value)
                    }
                  />
                  <input
                    type="text"
                    spellCheck={false}
                    autoComplete="off"
                    dir="ltr"
                    aria-label={translate(locale, 'palette.hex', { name })}
                    aria-invalid={invalid}
                    aria-describedby={invalid || adjusted ? info : undefined}
                    value={drafts[role] ?? value.toUpperCase()}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) =>
                      update(role, event.currentTarget.value)
                    }
                  />
                  <button
                    type="button"
                    className="button"
                    title={reset}
                    aria-label={reset}
                    disabled={
                      !invalid && overrides?.[role] === originalColors?.[role]
                    }
                    onClick={() => update(role)}
                  >
                    <Icon name="undo" />
                  </button>
                </div>
                {(invalid || adjusted) && (
                  <small id={info} role={invalid ? 'alert' : undefined}>
                    {invalid
                      ? t('palette.invalidHex')
                      : translate(locale, 'palette.adjusted', {
                          color: colors[role].toUpperCase(),
                        })}
                  </small>
                )}
              </div>
            );
          })}
        </div>
        <div className="palette-tuning">
          <label className="personal-range">
            <span>{t('palette.radius')}</span>
            <span aria-hidden="true">{radiusLabel}</span>
            <input
              type="range"
              min={0}
              max={12}
              value={radius}
              aria-valuetext={radiusLabel}
              onChange={(event) =>
                edit({
                  radius:
                    event.currentTarget.valueAsNumber === 2
                      ? undefined
                      : event.currentTarget.valueAsNumber,
                })
              }
            />
          </label>
          <button
            type="button"
            className="button"
            disabled={
              !pending &&
              (code ? editorRoles : overrideRoles).every(
                (key) => overrides?.[key] === originalColors?.[key],
              )
            }
            onClick={() => {
              setDrafts({});
              onInvalid(false);
              const values = { ...overrides };
              for (const role of code ? editorRoles : overrideRoles) {
                if (originalColors?.[role]) values[role] = originalColors[role];
                else delete values[role];
              }
              edit({ [mode]: Object.keys(values).length ? values : undefined });
            }}
          >
            {t('palette.resetMode')}
          </button>
        </div>
      </div>
    </details>
  );
}
