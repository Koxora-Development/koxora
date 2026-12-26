import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  readTextRegions,
  importSql,
  SqlError,
  sqlLimit,
} from '@koxora/editor-core';
import type { Project } from '@koxora/project';

import { schemaError } from './sql-error';
export function SqlImportDialog({
  locale,
  onClose,
  onImport,
  busy,
}: {
  locale: string;
  onClose: () => void;
  onImport: (project: Project) => Promise<boolean>;
  busy: boolean;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [source, setSource] = useState('');
  const [original, setOriginal] = useState('');
  const [confirm, setConfirm] = useState<{ replacement?: string }>();
  const [project, setProject] = useState<Project>();
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  const locked = working;
  const dirty = source !== original;
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const page = project?.documents[0].pages[0];
  function reset(value: string) {
    setSource(value);
    setError('');
    setProject(undefined);
  }
  function replace(value: string) {
    setOriginal(value);
    reset(value);
  }
  function close() {
    if (pending.current || locked) return;
    if (dirty) setConfirm({});
    else onClose();
  }
  function preview() {
    if (locked || pending.current) return;
    try {
      const next = importSql(
        source,
        undefined,
        () => crypto.randomUUID(),
        new Date().toISOString(),
      );
      setProject(next);
      setError('');
    } catch (e) {
      setError(schemaError(locale, e));
      setProject(undefined);
    }
  }
  async function file(input: File) {
    if (locked || pending.current) return;
    pending.current = true;
    setWorking(true);
    setProject(undefined);
    try {
      if (input.size > sqlLimit) throw new SqlError('limit');
      const value = new TextDecoder('utf-8', { fatal: true }).decode(
        await input.arrayBuffer(),
      );
      if (dirty && value !== source) setConfirm({ replacement: value });
      else replace(value);
    } catch (e) {
      setError(
        e instanceof SqlError
          ? schemaError(locale, e)
          : t('import.graph.fileError'),
      );
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }
  async function create() {
    if (!project || pending.current || locked || busy) return;
    pending.current = true;
    setWorking(true);
    try {
      if (await onImport(project)) onClose();
      else setError(t('import.graph.preserve'));
    } catch {
      setError(t('import.graph.preserve'));
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }
  return (
    <Dialog
      title={t('sql.menu')}
      className="project-data-dialog sql-import"
      onCancel={close}
    >
      <div className="project-data-body">
        <p className="project-data-meta">{t('sql.help')}</p>
        <label className="project-data-field">
          {t('import.graph.file')}
          <input
            type="file"
            accept=".sql,text/plain,application/sql"
            disabled={locked}
            onChange={(event) => {
              const input = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (input) void file(input);
            }}
          />
        </label>
        <label className="project-data-field">
          {t('export.graph.sql')}
          <textarea
            className="diagram-text-source"
            dir="ltr"
            spellCheck={false}
            rows={10}
            value={source}
            readOnly={locked}
            onChange={(event) => reset(event.currentTarget.value)}
          />
        </label>
        {page && (
          <div role="status" className="project-data-preview">
            <strong>
              {translate(locale, 'sql.preview', {
                tables: page.nodes.length,
                links: page.connections.length,
              })}
            </strong>
            <ul>
              {page.nodes.map((n) => {
                const r = readTextRegions(n);
                return (
                  <li key={n.id}>
                    <bdi>{r?.type === 'table' && r.cells[0][0]}</bdi>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {error && (
          <p role="alert" className="error project-data-error">
            {error}
          </p>
        )}
      </div>
      <div className="dialog-actions">
        <button
          type="button"
          className="button"
          disabled={locked}
          onClick={close}
        >
          {t('project.cancel')}
        </button>
        <button
          type="button"
          className="button"
          disabled={locked || !source.trim()}
          onClick={preview}
        >
          {t('templates.preview')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!project || locked || busy}
          onClick={() => void create()}
        >
          {t('project.create')}
        </button>
      </div>
      {confirm && (
        <Dialog
          title={t('source.pending')}
          onCancel={() => setConfirm(undefined)}
        >
          <div className="dialog-actions">
            <button
              type="button"
              className="button"
              onClick={() => setConfirm(undefined)}
            >
              {t('project.cancel')}
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setConfirm(undefined);
                if (confirm.replacement === undefined) onClose();
                else replace(confirm.replacement);
              }}
            >
              {t('source.discard')}
            </button>
          </div>
        </Dialog>
      )}
    </Dialog>
  );
}
