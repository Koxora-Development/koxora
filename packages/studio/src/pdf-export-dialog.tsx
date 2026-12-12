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
  paperSizes,
  type PrintSelection,
} from './print-layout';
import './project-data.css';
import './pdf-export-dialog.css';

type ExportMode = 'pdf' | 'print';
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

const scopes = ['page', 'document'] as const;
const formats = Object.keys(paperSizes) as PrintSelection['paper'][];
const orientations = ['portrait', 'landscape'] as const;
const scales = ['fit', 'actual'] as const;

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
  pageTitle,
  documentTitle,
  pageCount,
  mode,
  onPreview,
  onPrint,
  onExport,
  onClose,
}: {
  locale: string;
  pageTitle: string;
  documentTitle: string;
  pageCount: number;
  mode: ExportMode;
  onPreview: RenderPreview;
  onPrint: (selection: PrintSelection) => Promise<void>;
  onExport: (selection: PrintSelection) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const [selection, setSelection] = useState(defaultPrintSelection);
  const [showPreview, setShowPreview] = useState(mode === 'print');
  const [pageIndex, setPageIndex] = useState(0);
  const [working, setWorking] = useState<ExportMode | null>(null);
  const [feedback, setFeedback] = useState<MessageKey | null>(null);
  const feedbackId = useId();
  const submitting = useRef(false);
  const focusAfterExport = useRef<ExportMode | null>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const printButton = useRef<HTMLButtonElement>(null);
  const validMargin =
    Number.isInteger(selection.marginMm) &&
    selection.marginMm >= 0 &&
    selection.marginMm <= 40;
  const issue = validMargin ? feedback : 'pdfExport.marginError';
  const outputDisabled = working !== null || !validMargin;

  useLayoutEffect(() => {
    if (working || !focusAfterExport.current) return;
    const button =
      focusAfterExport.current === 'pdf' ? exportButton : printButton;
    focusAfterExport.current = null;
    button.current?.focus();
  }, [working]);

  function change<K extends keyof PrintSelection>(
    key: K,
    value: PrintSelection[K],
  ) {
    setSelection((current) => ({ ...current, [key]: value }));
    setFeedback(null);
  }

  async function submit(action: ExportMode) {
    if (submitting.current || !validMargin) return;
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

  const wholeDocument = selection.scope === 'document';
  const printAction = mode === 'print';
  const count = wholeDocument ? pageCount : 1;
  const primaryLabel = printAction
    ? 'pdfExport.printConfirm'
    : 'pdfExport.confirm';
  const secondaryLabel = printAction
    ? 'pdfExport.confirm'
    : 'pdfExport.printConfirm';

  return (
    <Dialog
      title={t(printAction ? 'pdfExport.printTitle' : 'pdfExport.title')}
      className={`project-data-dialog diagram-export-dialog pdf-export-dialog${showPreview ? ' pdf-export-dialog-preview' : ''}`}
      onCancel={close}
    >
      <form
        className="diagram-export-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit(mode);
        }}
      >
        <div className="project-data-body print-dialog-body">
          <div className="print-settings">
            <p className="diagram-export-page">
              {wholeDocument ? documentTitle : pageTitle}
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
                  onChange={(event) => {
                    const scope = scopes.find(
                      (item) => item === event.currentTarget.value,
                    );
                    if (!scope) return;
                    change('scope', scope);
                    setPageIndex(0);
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
                {t('pdfExport.paper')}
                <select
                  value={selection.paper}
                  onChange={(event) => {
                    const paper = formats.find(
                      (item) => item === event.currentTarget.value,
                    );
                    if (paper) change('paper', paper);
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
                    if (orientation) change('orientation', orientation);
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
                    change('marginMm', event.currentTarget.valueAsNumber)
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
                    if (scale) change('scale', scale);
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
                  change('coordinates', event.currentTarget.checked)
                }
                disabled={working !== null}
              />
              {t('pdfExport.coordinates')}
            </label>
            {!showPreview && wholeDocument && pageCount > 1 && (
              <p className="project-data-meta" aria-live="polite">
                {t('pdfExport.pageCount', {
                  count: new Intl.NumberFormat(locale).format(pageCount),
                })}
              </p>
            )}
            {!printAction && (
              <p className="project-data-meta">{t('pdfExport.printNote')}</p>
            )}
          </div>
          {showPreview && validMargin && (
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
            {t(issue)}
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
            ref={printAction ? exportButton : printButton}
            onClick={() => void submit(printAction ? 'pdf' : 'print')}
            disabled={outputDisabled}
          >
            {t(secondaryLabel)}
          </button>
          <button
            type="submit"
            className="button primary"
            ref={printAction ? printButton : exportButton}
            disabled={outputDisabled}
          >
            {t(primaryLabel)}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
