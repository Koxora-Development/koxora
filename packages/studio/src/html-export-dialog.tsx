import { installedThemes, themeName } from './palette-library';
import {
  type CSSProperties,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Dialog } from '@koxora/ui';
import { DiagramExportError } from './diagram-export';
import {
  maxHtmlExportPages,
  type HtmlExportScope,
  type HtmlExportOptions,
} from './html-export';
import {
  interfacePalettes,
  type InterfacePalette,
  type PaletteChoice,
} from './preferences';
import { htmlViewerColors } from './html-viewer-colors';
import './project-data.css';
import './html-export-dialog.css';

const scopes = ['page', 'document', 'project'] as const;

export function HtmlExportDialog({
  locale,
  pageCounts,
  palettes,
  onExport,
  onClose,
}: {
  locale: string;
  palettes: PaletteChoice;
  pageCounts: Record<HtmlExportScope, number>;
  onExport: (
    scope: HtmlExportScope,
    options: HtmlExportOptions,
  ) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const [scope, setScope] = useState<HtmlExportScope>('page');
  const group = useId();
  const [palette, setPalette] = useState('classic');
  const [dark, setDark] = useState(false);
  const themes = installedThemes(palettes);
  const choices = [
    ...interfacePalettes
      .filter((p) => p !== 'custom' || palettes.customPalette)
      .map((p) => ({
        key: p as string,
        palette: p as InterfacePalette,
        label:
          p === 'custom' && palettes.customPalette?.name
            ? palettes.customPalette.name + ' · ' + t('palette.custom')
            : t(`palette.${p}`),
        personal: p === 'custom' ? palettes.customPalette : undefined,
      })),
    ...themes.map((theme, index) => ({
      key: index === 0 ? 'marketplace' : 'marketplace-' + index,
      palette: 'marketplace' as const,
      label: themeName(themes, theme) + ' · ' + t('marketplace.title'),
      personal: theme.current,
    })),
  ];
  const choice = choices.find((option) => option.key === palette) ?? choices[0];
  const { palette: selected, personal } = choice;
  const [includeValues, setIncludeValues] = useState(false);
  const [includeConnections, setIncludeConnections] = useState(false);
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState<MessageKey | null>(null);
  const submitting = useRef(false);
  const restoreFocus = useRef(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  const numbers = new Intl.NumberFormat(locale);
  const count = pageCounts[scope];
  const tooManyPages = count > maxHtmlExportPages;

  useLayoutEffect(() => {
    if (working || !restoreFocus.current) return;
    restoreFocus.current = false;
    saveButton.current?.focus();
  }, [working]);

  async function submit() {
    if (submitting.current || tooManyPages) return;
    submitting.current = true;
    restoreFocus.current = true;
    setWorking(true);
    setFeedback(null);
    try {
      if (
        await onExport(scope, {
          style: { palette: selected, dark, personal },
          includeValues,
          includeConnections,
        })
      )
        onClose();
    } catch (error) {
      setFeedback(
        error instanceof DiagramExportError
          ? `htmlExport.error.${error.code}`
          : 'htmlExport.error.save',
      );
    } finally {
      submitting.current = false;
      setWorking(false);
    }
  }

  function close() {
    if (!submitting.current) onClose();
  }

  return (
    <Dialog
      title={t('htmlExport.title')}
      className="project-data-dialog diagram-export-dialog html-export-dialog"
      onCancel={close}
    >
      <form
        className="diagram-export-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="project-data-body">
          <label className="project-data-field">
            {t('htmlExport.scope')}
            <select
              value={scope}
              onChange={(event) => {
                const next = scopes.find(
                  (item) => item === event.currentTarget.value,
                );
                if (!next) return;
                setScope(next);
                setFeedback(null);
              }}
              disabled={working}
            >
              {scopes.map((item) => (
                <option key={item} value={item}>
                  {t(`htmlExport.scope.${item}`)}
                </option>
              ))}
            </select>
          </label>
          {count > 1 && (
            <p className="project-data-meta">
              {t('htmlExport.pageCount', { count: numbers.format(count) })}
            </p>
          )}
          <label className="project-data-field">
            {t('htmlExport.style')}
            <select
              value={choice.key}
              disabled={working}
              onChange={(event) => setPalette(event.currentTarget.value)}
            >
              {choices.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="html-viewer-themes" disabled={working}>
            <legend>{t('preferences.theme')}</legend>
            <div>
              {(['light', 'dark'] as const).map((theme) => {
                const colors = htmlViewerColors({
                  palette: selected,
                  dark: theme === 'dark',
                  personal,
                });
                return (
                  <label key={theme}>
                    <span
                      className="html-theme-preview"
                      aria-hidden="true"
                      style={
                        {
                          '--sample-background': colors.background,
                          '--sample-surface': colors.surface,
                          '--sample-ink': colors.ink,
                          '--sample-line': colors.line,
                          '--sample-accent': colors.accent,
                        } as CSSProperties
                      }
                    >
                      <span>
                        <i />
                        <i />
                        <i />
                      </span>
                    </span>
                    <span>
                      <input
                        type="radio"
                        name={group}
                        value={theme}
                        checked={dark === (theme === 'dark')}
                        onChange={() => setDark(theme === 'dark')}
                      />
                      {t(`theme.${theme}`)}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <p className="project-data-meta">{t('htmlExport.styleHint')}</p>
          <label className="html-export-option">
            <input
              type="checkbox"
              checked={includeValues}
              disabled={working}
              onChange={(event) =>
                setIncludeValues(event.currentTarget.checked)
              }
            />{' '}
            {t('htmlExport.chartValues')}
          </label>
          <label className="html-export-option">
            <input
              type="checkbox"
              checked={includeConnections}
              disabled={working}
              onChange={(event) =>
                setIncludeConnections(event.currentTarget.checked)
              }
            />{' '}
            {t('htmlExport.connectionIndex')}
          </label>
          <p className="project-data-meta">{t('htmlExport.contentsNote')}</p>
        </div>
        {(tooManyPages || feedback) && (
          <p className="error project-data-error" role="alert">
            {tooManyPages
              ? t('htmlExport.tooManyPages', {
                  count: numbers.format(maxHtmlExportPages),
                })
              : feedback && t(feedback)}
          </p>
        )}
        {working && (
          <p className="project-data-working" role="status">
            {t('htmlExport.working')}
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button"
            onClick={close}
            disabled={working}
          >
            {t('project.cancel')}
          </button>
          <button
            type="submit"
            className="button primary"
            ref={saveButton}
            disabled={working || tooManyPages}
          >
            {t('htmlExport.confirm')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
