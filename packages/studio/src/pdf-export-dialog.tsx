import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Dialog } from '@koxora/ui';
import { DiagramExportError } from './diagram-export';
import {
  defaultPrintSelection,
  maxPrintPages,
  paperSizes,
  selectPrintPages,
  type PrintSelection,
  type PrintSettings,
} from './print-layout';
import {
  builtInPrintPresets,
  readPersonalPrintPreset,
  savePersonalPrintPreset,
} from './print-profiles';
import './project-data.css';
import './pdf-export-dialog.css';

type OutputAction = 'pdf' | 'print';
type PreviewPage = {
  svg: string;
  width: number;
  height: number;
  title: string;
  clipped: boolean;
};
type RenderPreview = (
  selection: PrintSelection,
  pageIndex: number,
) => Promise<PreviewPage>;

type BuiltInPreset = keyof typeof builtInPrintPresets;
type LayoutPreset = BuiltInPreset | 'personal' | 'custom';
type DialogSelection = PrintSelection & { selectedPageIds: readonly string[] };

const scopes = ['page', 'document', 'selection'] as const;
const formats = Object.keys(paperSizes) as PrintSelection['paper'][];
const orientations = ['portrait', 'landscape'] as const;
const scales = ['fit', 'actual'] as const;
const presets = Object.keys(builtInPrintPresets) as BuiltInPreset[];

function previewImage(svg: string): Promise<string> {
  // The desktop webview allows data images in its content security policy.
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(
      new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    );
  });
}

function PrintPreview({
  locale,
  selection,
  pageIndex,
  count,
  disabled,
  onPage,
  onPreview,
}: {
  locale: string;
  selection: PrintSelection;
  pageIndex: number;
  count: number;
  disabled: boolean;
  onPage: (index: number) => void;
  onPreview: RenderPreview;
}) {
  const [result, setResult] = useState<{
    locale: string;
    selection: PrintSelection;
    pageIndex: number;
    image: (Omit<PreviewPage, 'svg'> & { src: string }) | null;
  } | null>(null);
  const render = useEffectEvent(onPreview);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const { svg, ...page } = await render(selection, pageIndex);
        if (!active) return;
        const src = await previewImage(svg);
        if (active)
          setResult({ locale, selection, pageIndex, image: { ...page, src } });
      } catch {
        if (active) setResult({ locale, selection, pageIndex, image: null });
      }
    }

    const timer = window.setTimeout(() => void refresh(), 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [locale, selection, pageIndex]);

  const current =
    result?.locale === locale &&
    result.selection === selection &&
    result.pageIndex === pageIndex
      ? result
      : null;
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const numbers = new Intl.NumberFormat(locale);

  return (
    <section className="print-preview" aria-label={t('pdfExport.preview')}>
      {count > 1 && (
        <div className="print-preview-pages">
          <button
            type="button"
            className="button"
            aria-label={t('pdfExport.previousPage')}
            disabled={pageIndex === 0 || disabled}
            onClick={() => onPage(pageIndex - 1)}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <p aria-live="polite">
            {t('pdfExport.previewPage', {
              page: numbers.format(pageIndex + 1),
              count: numbers.format(count),
            })}
          </p>
          <button
            type="button"
            className="button"
            aria-label={t('pdfExport.nextPage')}
            disabled={pageIndex === count - 1 || disabled}
            onClick={() => onPage(pageIndex + 1)}
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>
      )}
      <div className="print-preview-paper">
        {current?.image ? (
          <img
            src={current.image.src}
            width={Math.ceil(current.image.width)}
            height={Math.ceil(current.image.height)}
            alt={current.image.title}
          />
        ) : (
          <p role="status">
            {t(current ? 'pdfExport.previewError' : 'pdfExport.previewWorking')}
          </p>
        )}
      </div>
      {current?.image?.clipped && (
        <p role="status">{t('pdfExport.previewClipped')}</p>
      )}
    </section>
  );
}

export function PdfExportDialog({
  locale,
  activePageId,
  pageTitle,
  documentTitle,
  documentPages,
  onPreview,
  onPrint,
  onExport,
  onClose,
}: {
  locale: string;
  activePageId: string;
  pageTitle: string;
  documentTitle: string;
  documentPages: readonly { id: string; title: string }[];
  onPreview: RenderPreview;
  onPrint: (selection: PrintSelection) => Promise<void>;
  onExport: (selection: PrintSelection) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const numbers = new Intl.NumberFormat(locale);
  const [selection, setSelection] = useState<DialogSelection>(() => ({
    ...defaultPrintSelection,
    selectedPageIds: [activePageId],
  }));
  const [preset, setPreset] = useState<LayoutPreset>('standard');
  const [personalPreset, setPersonalPreset] = useState(readPersonalPrintPreset);
  const [presetFeedback, setPresetFeedback] = useState<MessageKey | null>(null);
  const [showPreview, setShowPreview] = useState(true);
  const [pageIndex, setPageIndex] = useState(0);
  const [working, setWorking] = useState<OutputAction | null>(null);
  const [feedback, setFeedback] = useState<MessageKey | null>(null);
  const feedbackId = useId();
  const submitting = useRef(false);
  const focusAfterExport = useRef<OutputAction | null>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const printButton = useRef<HTMLButtonElement>(null);
  const validMargin =
    Number.isInteger(selection.marginMm) &&
    selection.marginMm >= 0 &&
    selection.marginMm <= 40;
  const count = selectPrintPages(documentPages, activePageId, selection).length;
  const pageIssue =
    count === 0
      ? 'pdfExport.selectionEmpty'
      : count > maxPrintPages
        ? 'pdfExport.selectionLimit'
        : null;
  const issue = validMargin ? (pageIssue ?? feedback) : 'pdfExport.marginError';
  const canOutput = validMargin && !pageIssue;
  const outputDisabled = working !== null || !canOutput;

  useLayoutEffect(() => {
    if (working || !focusAfterExport.current) return;
    const button =
      focusAfterExport.current === 'pdf' ? exportButton : printButton;
    focusAfterExport.current = null;
    button.current?.focus();
  }, [working]);

  function changeSettings(
    patch: Partial<PrintSettings>,
    preset: LayoutPreset = 'custom',
  ) {
    setSelection((current) => ({ ...current, ...patch }));
    setPreset(preset);
    setPresetFeedback(null);
    setFeedback(null);
  }

  function changeScope(scope: PrintSelection['scope']) {
    setSelection((current) => ({ ...current, scope }));
    setPageIndex(0);
    setFeedback(null);
  }

  function changePage(pageId: string, checked: boolean) {
    setSelection((current) => {
      const selected = new Set(current.selectedPageIds);
      if (checked) selected.add(pageId);
      else selected.delete(pageId);
      return { ...current, selectedPageIds: [...selected] };
    });
    setPageIndex(0);
    setFeedback(null);
  }

  function choosePreset(value: string) {
    if (value === 'personal' && personalPreset) {
      changeSettings(personalPreset, 'personal');
      return;
    }
    const builtIn = presets.find((item) => item === value);
    if (builtIn) changeSettings(builtInPrintPresets[builtIn], builtIn);
  }

  function savePreset() {
    if (submitting.current || !validMargin) return;
    const { paper, orientation, marginMm, scale, coordinates } = selection;
    const settings = { paper, orientation, marginMm, scale, coordinates };
    if (!savePersonalPrintPreset(settings)) {
      setPresetFeedback('pdfExport.preset.saveError');
      return;
    }
    setPersonalPreset(settings);
    setPreset('personal');
    setPresetFeedback('pdfExport.preset.saved');
  }

  async function submit(action: OutputAction) {
    if (submitting.current || !canOutput) return;
    submitting.current = true;
    focusAfterExport.current = action;
    setWorking(action);
    setFeedback(null);
    try {
      if (action === 'print') {
        await onPrint(selection);
      } else if (await onExport(selection)) {
        focusAfterExport.current = null;
        onClose();
      }
    } catch (error) {
      setFeedback(
        error instanceof DiagramExportError &&
          (action === 'pdf' || error.code !== 'encoding')
          ? `pdfExport.error.${error.code}`
          : action === 'print'
            ? 'pdfExport.printError'
            : 'pdfExport.error.save',
      );
    } finally {
      submitting.current = false;
      setWorking(null);
    }
  }

  function close() {
    if (!submitting.current) onClose();
  }

  const activePageOnly = selection.scope === 'page';
  const selectedIds = new Set(selection.selectedPageIds);
  const pageDescription =
    issue === pageIssue && pageIssue ? feedbackId : undefined;

  return (
    <Dialog
      title={t('pdfExport.printTitle')}
      className={`project-data-dialog diagram-export-dialog pdf-export-dialog${showPreview ? ' pdf-export-dialog-preview' : ''}`}
      onCancel={close}
    >
      <form
        className="diagram-export-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit('print');
        }}
      >
        <div className="project-data-body print-dialog-body">
          <div className="print-settings">
            <p className="diagram-export-page">
              {activePageOnly ? pageTitle : documentTitle}
            </p>
            <label className="checkbox-label print-option">
              <input
                type="checkbox"
                checked={showPreview}
                onChange={(event) =>
                  setShowPreview(event.currentTarget.checked)
                }
                disabled={working !== null}
              />
              {t('pdfExport.preview')}
            </label>
            <div className="project-data-fields">
              <label className="project-data-field">
                {t('pdfExport.scope')}
                <select
                  value={selection.scope}
                  aria-describedby={pageDescription}
                  onChange={(event) => {
                    const scope = scopes.find(
                      (item) => item === event.currentTarget.value,
                    );
                    if (scope) changeScope(scope);
                  }}
                  disabled={working !== null}
                >
                  {scopes.map((scope) => (
                    <option key={scope} value={scope}>
                      {t(`pdfExport.scope.${scope}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="project-data-field">
                {t('pdfExport.layoutPreset')}
                <select
                  value={preset}
                  onChange={(event) => choosePreset(event.currentTarget.value)}
                  disabled={working !== null}
                >
                  {presets.map((name) => (
                    <option key={name} value={name}>
                      {t(`pdfExport.preset.${name}`)}
                    </option>
                  ))}
                  {personalPreset && (
                    <option value="personal">
                      {t('pdfExport.preset.personal')}
                    </option>
                  )}
                  {preset === 'custom' && (
                    <option value="custom" disabled>
                      {t('pdfExport.preset.custom')}
                    </option>
                  )}
                </select>
              </label>
            </div>
            {selection.scope === 'selection' && (
              <fieldset
                className="print-page-selection"
                aria-describedby={pageDescription}
              >
                <legend>{t('pdfExport.selectedPages')}</legend>
                <div className="print-page-selection-list">
                  {documentPages.map(({ id, title }, index) => (
                    <label className="checkbox-label print-option" key={id}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(id)}
                        onChange={(event) =>
                          changePage(id, event.currentTarget.checked)
                        }
                        disabled={working !== null}
                      />
                      {t('pdfExport.numberedPage', {
                        number: numbers.format(index + 1),
                        title,
                      })}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="project-data-fields">
              <label className="project-data-field">
                {t('pdfExport.paper')}
                <select
                  value={selection.paper}
                  onChange={(event) => {
                    const paper = formats.find(
                      (item) => item === event.currentTarget.value,
                    );
                    if (paper) changeSettings({ paper });
                  }}
                  disabled={working !== null}
                >
                  {formats.map((paper) => (
                    <option key={paper} value={paper}>
                      {t(`pdfExport.paper.${paper}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="project-data-field">
                {t('pdfExport.orientation')}
                <select
                  value={selection.orientation}
                  onChange={(event) => {
                    const orientation = orientations.find(
                      (item) => item === event.currentTarget.value,
                    );
                    if (orientation) changeSettings({ orientation });
                  }}
                  disabled={working !== null}
                >
                  {orientations.map((orientation) => (
                    <option key={orientation} value={orientation}>
                      {t(`pdfExport.orientation.${orientation}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="project-data-field">
                {t('pdfExport.margin')}
                <input
                  type="number"
                  min={0}
                  max={40}
                  step={1}
                  required
                  aria-invalid={!validMargin}
                  aria-describedby={validMargin ? undefined : feedbackId}
                  value={
                    Number.isNaN(selection.marginMm) ? '' : selection.marginMm
                  }
                  onChange={(event) =>
                    changeSettings({
                      marginMm: event.currentTarget.valueAsNumber,
                    })
                  }
                  disabled={working !== null}
                />
              </label>
              <label className="project-data-field">
                {t('pdfExport.scale')}
                <select
                  value={selection.scale}
                  onChange={(event) => {
                    const scale = scales.find(
                      (item) => item === event.currentTarget.value,
                    );
                    if (scale) changeSettings({ scale });
                  }}
                  disabled={working !== null}
                >
                  {scales.map((scale) => (
                    <option key={scale} value={scale}>
                      {t(`pdfExport.scale.${scale}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="checkbox-label print-option">
              <input
                type="checkbox"
                checked={selection.coordinates}
                onChange={(event) =>
                  changeSettings({ coordinates: event.currentTarget.checked })
                }
                disabled={working !== null}
              />
              {t('pdfExport.coordinates')}
            </label>
            <div className="print-preset-actions">
              <button
                type="button"
                className="button"
                onClick={savePreset}
                disabled={working !== null || !validMargin}
              >
                {t(
                  personalPreset
                    ? 'pdfExport.preset.update'
                    : 'pdfExport.preset.save',
                )}
              </button>
              {presetFeedback && (
                <p
                  className={
                    presetFeedback === 'pdfExport.preset.saved'
                      ? 'project-data-meta'
                      : 'error'
                  }
                  role={
                    presetFeedback === 'pdfExport.preset.saved'
                      ? 'status'
                      : 'alert'
                  }
                >
                  {t(presetFeedback)}
                </p>
              )}
            </div>
            {!showPreview && !activePageOnly && !pageIssue && count > 1 && (
              <p className="project-data-meta" aria-live="polite">
                {t('pdfExport.pageCount', {
                  count: numbers.format(count),
                })}
              </p>
            )}
          </div>
          {showPreview && canOutput && (
            <PrintPreview
              locale={locale}
              selection={selection}
              pageIndex={pageIndex}
              count={count}
              disabled={working !== null}
              onPage={setPageIndex}
              onPreview={onPreview}
            />
          )}
        </div>
        {issue && (
          <p id={feedbackId} className="error project-data-error" role="alert">
            {t(
              issue,
              issue === 'pdfExport.selectionLimit'
                ? { count: numbers.format(maxPrintPages) }
                : undefined,
            )}
          </p>
        )}
        {working && (
          <p className="project-data-working" role="status">
            {t(
              working === 'pdf'
                ? 'pdfExport.working'
                : 'pdfExport.printWorking',
            )}
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button"
            onClick={close}
            disabled={working !== null}
          >
            {t('project.cancel')}
          </button>
          <button
            type="button"
            className="button"
            ref={exportButton}
            onClick={() => void submit('pdf')}
            disabled={outputDisabled}
          >
            {t('pdfExport.confirm')}
          </button>
          <button
            type="submit"
            className="button primary"
            ref={printButton}
            disabled={outputDisabled}
          >
            {t('pdfExport.printConfirm')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
