import { useLayoutEffect, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Dialog } from '@koxora/ui';
import { DiagramExportError } from './diagram-export';
import type { PdfExportSelection } from './pdf-export';
import './project-data.css';

const choices = {
  scope: ['page', 'document'],
  paper: ['a4', 'letter'],
  orientation: ['portrait', 'landscape'],
} as const satisfies {
  [Field in keyof PdfExportSelection]: readonly PdfExportSelection[Field][];
};

export function PdfExportDialog({
  locale,
  pageTitle,
  documentTitle,
  pageCount,
  onExport,
  onClose,
}: {
  locale: string;
  pageTitle: string;
  documentTitle: string;
  pageCount: number;
  onExport: (selection: PdfExportSelection) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const [selection, setSelection] = useState<PdfExportSelection>({
    scope: 'page',
    paper: 'a4',
    orientation: 'portrait',
  });
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState<MessageKey | null>(null);
  const submitting = useRef(false);
  const focusAfterExport = useRef(false);
  const exportButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!working && focusAfterExport.current) {
      focusAfterExport.current = false;
      exportButton.current?.focus();
    }
  }, [working]);

  function change(field: keyof PdfExportSelection, value: string) {
    const choice = choices[field].find((item) => item === value);
    if (!choice) return;
    setSelection((current) => ({ ...current, [field]: choice }));
    setFeedback(null);
  }

  async function exportPdf() {
    if (submitting.current) return;
    submitting.current = true;
    focusAfterExport.current = true;
    setWorking(true);
    setFeedback(null);
    try {
      if (await onExport(selection)) {
        focusAfterExport.current = false;
        onClose();
      }
    } catch (error) {
      setFeedback(
        error instanceof DiagramExportError
          ? `pdfExport.error.${error.code}`
          : 'pdfExport.error.save',
      );
    } finally {
      submitting.current = false;
      setWorking(false);
    }
  }

  function close() {
    if (!submitting.current) onClose();
  }

  const wholeDocument = selection.scope === 'document';
  return (
    <Dialog
      title={t('pdfExport.title')}
      className="project-data-dialog diagram-export-dialog"
      onCancel={close}
    >
      <form
        className="diagram-export-form"
        onSubmit={(event) => {
          event.preventDefault();
          void exportPdf();
        }}
      >
        <div className="project-data-body">
          <p className="diagram-export-page">
            {wholeDocument ? documentTitle : pageTitle}
          </p>
          <div className="project-data-fields">
            <label className="project-data-field">
              {t('pdfExport.scope')}
              <select
                value={selection.scope}
                onChange={(event) => change('scope', event.currentTarget.value)}
                disabled={working}
              >
                {choices.scope.map((scope) => (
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
                onChange={(event) => change('paper', event.currentTarget.value)}
                disabled={working}
              >
                {choices.paper.map((paper) => (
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
                onChange={(event) =>
                  change('orientation', event.currentTarget.value)
                }
                disabled={working}
              >
                {choices.orientation.map((orientation) => (
                  <option key={orientation} value={orientation}>
                    {t(`pdfExport.orientation.${orientation}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {wholeDocument && pageCount > 1 && (
            <p className="project-data-meta" aria-live="polite">
              {t('pdfExport.pageCount', {
                count: new Intl.NumberFormat(locale).format(pageCount),
              })}
            </p>
          )}
          <p className="project-data-meta">{t('pdfExport.printNote')}</p>
        </div>
        {feedback && (
          <p className="error project-data-error" role="alert">
            {t(feedback)}
          </p>
        )}
        {working && (
          <p className="project-data-working" role="status">
            {t('pdfExport.working')}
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
            ref={exportButton}
            disabled={working}
          >
            {t('pdfExport.confirm')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
