import { useMemo, useRef, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  DiagramTextError,
  exportDiagramText,
  exportSql,
  exportSchedule,
  type DiagramOutput,
} from '@koxora/editor-core';
import type { Page, Project } from '@koxora/project';
import { DiagramEditor } from './diagram-editor';
import { schemaError } from './sql-error';
import './project-data.css';
type Output = DiagramOutput | 'sql';
const outputs: Output[] = ['mmd', 'md', 'dot', 'json', 'sql'];
type Props = { locale: string; onClose: () => void; busy: boolean } & (
  | {
      page: Page;
      project: Project;
      onExport: (format: Output, content: string) => Promise<boolean>;
    }
  | { page: null; onImport: (project: Project) => Promise<boolean> }
);

export function DiagramTextDialog(props: Props) {
  const { page, locale, onClose } = props;
  const t = (key: MessageKey) => translate(locale, key);
  const [format, setFormat] = useState<Output>('mmd');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [state, setState] = useState<'busy' | 'clean' | 'edited'>('clean');
  const [confirm, setConfirm] = useState(false);
  const pending = useRef(false);
  const locked = working || props.busy;
  const project = props.page ? props.project : null;
  const schedule = useMemo(
    () => (page && project ? exportSchedule(project, page) : null),
    [page, project],
  );
  const preview = useMemo(() => {
    if (!page) return null;
    try {
      if (format === 'sql') return { text: exportSql(page) };
      return {
        text:
          format === 'mmd' && schedule
            ? schedule
            : exportDiagramText(page, format),
      };
    } catch (e) {
      return {
        sqlError: format === 'sql' ? schemaError(locale, e) : undefined,
        error:
          e instanceof DiagramTextError ? e.code : ('unsupported' as const),
      };
    }
  }, [page, format, locale, schedule]);
  const message =
    error ||
    preview?.sqlError ||
    (preview?.error
      ? t(
          preview.error === 'size'
            ? 'export.graph.size'
            : 'export.graph.unsupported',
        )
      : '');
  async function submit() {
    if (!props.page || pending.current || locked) return;
    pending.current = true;
    setError('');
    setWorking(true);
    try {
      if (preview?.text && (await props.onExport(format, preview.text)))
        onClose();
    } catch {
      setError(t('export.graph.failed'));
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }
  function close() {
    if (pending.current || props.busy || state === 'busy') return;
    if (state === 'edited') setConfirm(true);
    else onClose();
  }
  if (!props.page)
    return (
      <Dialog
        title={t('import.graph.title')}
        className="source-dialog"
        onCancel={close}
      >
        <div className="source-split">
          <DiagramEditor {...props} onEditStatus={setState} onClose={close} />
        </div>
        {confirm && (
          <Dialog
            title={t('source.pending')}
            onCancel={() => setConfirm(false)}
          >
            <div className="dialog-actions">
              <button
                type="button"
                className="button"
                onClick={() => setConfirm(false)}
              >
                {t('project.cancel')}
              </button>
              <button
                type="button"
                className="button primary"
                onClick={onClose}
              >
                {t('source.discard')}
              </button>
            </div>
          </Dialog>
        )}
      </Dialog>
    );
  return (
    <Dialog
      title={t('export.graph.title')}
      className="project-data-dialog diagram-export-dialog"
      onCancel={close}
    >
      <form
        className="diagram-export-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="project-data-body">
          <p className="project-data-meta">
            {t(
              format === 'mmd' && schedule
                ? 'schedule.exportInfo'
                : 'export.graph.description',
            )}
          </p>
          <label className="project-data-field">
            {t('diagramExport.format')}
            <select
              value={format}
              disabled={locked}
              onChange={(event) => {
                const choice = outputs.find(
                  (value) => value === event.target.value,
                );
                if (choice) {
                  setFormat(choice);
                  setError('');
                }
              }}
            >
              {outputs.map((key) => (
                <option key={key} value={key}>
                  {t(
                    key === 'mmd' && schedule
                      ? 'schedule.export'
                      : (('export.graph.' + key) as MessageKey),
                  )}
                </option>
              ))}
            </select>
          </label>
          <label className="project-data-field">
            {t('export.graph.preview')}
            <textarea
              className="diagram-text-source"
              wrap="off"
              dir="ltr"
              spellCheck={false}
              value={preview?.text ?? ''}
              readOnly
            />
          </label>
        </div>
        {message && (
          <p role="alert" className="error project-data-error">
            {message}
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button"
            disabled={working}
            onClick={close}
          >
            {t('project.cancel')}
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={locked || !preview?.text}
          >
            {t('export.saveAs')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
