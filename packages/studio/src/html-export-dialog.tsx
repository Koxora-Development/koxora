import {
  DATA_CHART_KIND,
  type Project,
  type Page,
  type Document,
} from '@koxora/project';
import { pageLinks, layerStates } from '@koxora/editor-core';
import { htmlSelection, usedLayers } from './html-viewer';
import { installedThemes, themeName } from './palette-library';
import {
  type CSSProperties,
  useId,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Dialog } from '@koxora/ui';
import { DiagramExportError } from './diagram-export';
import {
  maxHtmlExportPages,
  sourcePages,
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
  target,
  palettes,
  onExport,
  onClose,
}: {
  locale: string;
  target: { project: Project; page: Page; document: Document };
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
  const [includeLayers, setIncludeLayers] = useState(false);
  const [includeExternal, setIncludeExternal] = useState(true);
  const [omitted, setOmitted] = useState<ReadonlySet<string>>(() => new Set());
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState<MessageKey | null>(null);
  const submitting = useRef(false);
  const restoreFocus = useRef(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  const numbers = new Intl.NumberFormat(locale);
  const count = pageCounts[scope];
  const tooManyPages = count > maxHtmlExportPages;
  const preview = useMemo(() => {
    if (tooManyPages) return [];
    const { project, page, document } = target;
    const pages = sourcePages(project, document.id, page.id, scope).pages;
    const all = htmlSelection(project, new Set()),
      selected = htmlSelection(project, omitted);
    return pages.map(({ page: original, owner }) => {
      const visible = selected.select(original);
      const links = [...pageLinks(project, visible).values()].flatMap((link) =>
        link.state === 'ready' && link.target.type === 'url'
          ? [link.target.url]
          : [],
      );
      return {
        visible,
        owner,
        layers: usedLayers(all.select(original)),
        states: layerStates(visible.layers),
        links,
      };
    });
  }, [scope, target, omitted, tooManyPages]);

  const tooManyLayers =
    includeLayers &&
    preview.some(({ visible }) => usedLayers(visible).length > 128);
  useLayoutEffect(() => {
    if (working || !restoreFocus.current) return;
    restoreFocus.current = false;
    saveButton.current?.focus();
  }, [working]);

  async function submit() {
    if (submitting.current || tooManyPages || tooManyLayers) return;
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
          includeLayers,
          includeExternal,
          omittedLayers: omitted,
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
          <label className="html-export-option">
            <input
              type="checkbox"
              checked={includeLayers}
              disabled={working}
              onChange={(event) => setIncludeLayers(event.target.checked)}
            />
            {t('htmlExport.showLayers')}
          </label>
          {preview.some((p) => p.links.length > 0) && (
            <label className="html-export-option">
              <input
                type="checkbox"
                checked={includeExternal}
                disabled={working}
                onChange={(event) => setIncludeExternal(event.target.checked)}
              />
              {t('htmlExport.external')}
            </label>
          )}
          {!tooManyPages && (
            <details className="html-review">
              <summary>{t('htmlExport.review')}</summary>
              {preview.map(({ visible, owner, layers, states, links }, i) => (
                <fieldset key={visible.id} disabled={working}>
                  <legend>
                    {numbers.format(i + 1)} · <bdi>{owner.title}</bdi> /{' '}
                    <bdi>{visible.title}</bdi>
                  </legend>
                  <p>
                    {t('htmlExport.items', {
                      shapes: numbers.format(visible.nodes.length),
                      connections: numbers.format(visible.connections.length),
                      charts: numbers.format(
                        visible.nodes.filter((n) => n.kind === DATA_CHART_KIND)
                          .length,
                      ),
                    })}
                  </p>
                  {layers.map((layer) => (
                    <label className="html-export-option" key={layer.id}>
                      <input
                        type="checkbox"
                        checked={!!states.get(layer.id)?.visible}
                        disabled={
                          !!layer.parentId &&
                          !states.get(layer.parentId)?.visible
                        }
                        onChange={(event) => {
                          const next = new Set(omitted);
                          if (event.target.checked) next.delete(layer.id);
                          else next.add(layer.id);
                          setOmitted(next);
                        }}
                      />
                      <bdi>{layer.title}</bdi>
                    </label>
                  ))}
                  {includeExternal &&
                    links.map((url, i) => (
                      <div key={i}>
                        <bdi>{url}</bdi>
                      </div>
                    ))}
                </fieldset>
              ))}
            </details>
          )}
          <p className="project-data-meta">{t('htmlExport.disclosure')}</p>
          <p className="project-data-meta">{t('htmlExport.contentsNote')}</p>
        </div>
        {(tooManyPages || tooManyLayers || feedback) && (
          <p className="error project-data-error" role="alert">
            {tooManyPages
              ? t('htmlExport.tooManyPages', {
                  count: numbers.format(maxHtmlExportPages),
                })
              : tooManyLayers
                ? t('htmlExport.layerLimit')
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
            disabled={working || tooManyPages || tooManyLayers}
          >
            {t('htmlExport.confirm')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
