import { useLayoutEffect, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Dialog } from '@koxora/ui';
import { DiagramExportError } from './diagram-export';
import {
  maxHtmlExportPages,
  type HtmlExportScope,
  type HtmlExportOptions,
} from './html-export';
import './project-data.css';

const scopes = ['page', 'document', 'project'] as const;

export function HtmlExportDialog({
  locale,
  pageCounts,
  onExport,
  onClose,
}: {
  locale: string;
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
      if (await onExport(scope, { includeValues, includeConnections }))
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
      className="project-data-dialog diagram-export-dialog"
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
          <label>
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
          <label>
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
