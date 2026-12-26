import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import {
  pageCode,
  pageCodeBytes,
  PageCodeError,
  samePageContent,
  type PageCode,
  type PageCodeCommit,
} from '@koxora/editor-core';
import type { Page, Project } from '@koxora/project';
import type { DraftText } from './source-recovery';
import { DiagramSourceField } from './diagram-source-field';

interface State {
  base: PageCode;
  text: string;
  error?: PageCodeError | 'conflict' | 'composing' | 'recovered';
}

function synced(base: PageCode): State {
  return { base, text: base.text };
}

export function PageCodeEditor({
  page,
  locale,
  format,
  selected,
  revealRequest,
  locked,
  project,
  onImportPage,
  onExportPage,
  onCommit,
  onPending,
  recovery,
  initialDraft,
  onDraft,
}: {
  recovery: ReactNode;
  initialDraft?: DraftText;
  onDraft: (
    draft: DraftText | null,
    base: Page,
    accepted?: boolean | 'unchanged',
  ) => void;
  page: Page;
  locale: string;
  format: ReactNode;
  selected: string | null;
  revealRequest?: number;
  locked: boolean;
  project: Project;
  onImportPage: (base: PageCode, text: string) => void;
  onExportPage: (base: PageCode) => Promise<boolean>;
  onCommit: PageCodeCommit;
  onPending: (dirty: boolean) => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const [state, setState] = useState<State>(() => {
    let base = pageCode(page);
    if (initialDraft?.aliases?.length) {
      const names = new Map(base.names);
      for (const [id, alias] of initialDraft.aliases) names.set(id, alias);
      base = { ...base, names };
    }
    return initialDraft === undefined
      ? synced(base)
      : { base, text: initialDraft.text, error: 'recovered' };
  });
  const [help, setHelp] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [file, setFile] = useState<{
    name: string;
    text: string;
    base: PageCode;
    projectId: string;
  } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const group = useRef<string | null>(null);
  const composing = useRef(false);
  const { base, error, text } = state;
  // An IME can send compositionend and input before React renders the
  // first commit. Only advance to our own accepted edits between renders.
  const accepted = useRef(base);
  useLayoutEffect(() => {
    accepted.current = base;
  }, [base]);
  const stale = !samePageContent(base.page, page);
  if (!error && stale) setState(synced(pageCode(page, base)));

  async function openFile(input: File) {
    setNotice('');
    setFile(null);
    if (input.size > pageCodeBytes) {
      setNotice(t('source.jsonLimit'));
      return;
    }
    setWorking(true);
    try {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(
        await input.arrayBuffer(),
      );
      setFile({
        name: input.name,
        text: content,
        base,
        projectId: project.manifest.projectId,
      });
    } catch {
      setNotice(t('import.graph.fileError'));
    } finally {
      setWorking(false);
    }
  }
  function addPage() {
    if (!file) return;
    try {
      if (
        file.projectId !== project.manifest.projectId ||
        !samePageContent(file.base.page, page) ||
        error
      )
        throw new Error('conflict');
      onImportPage(file.base, file.text);
    } catch (cause) {
      setNotice(
        cause instanceof PageCodeError
          ? cause.path === '2 MiB'
            ? t('source.jsonLimit')
            : t('source.codeError', { path: cause.path })
          : t('source.codeConflict'),
      );
    } finally {
      setFile(null);
    }
  }
  async function saveFile() {
    setNotice('');
    setWorking(true);
    try {
      await onExportPage(base);
    } catch (cause) {
      setNotice(
        t(
          cause instanceof PageCodeError
            ? 'source.jsonUnsupported'
            : 'export.graph.failed',
        ),
      );
    } finally {
      setWorking(false);
    }
  }
  function edit(value: string) {
    setNotice('');
    const from = accepted.current;
    const draft: DraftText = {
      format: 'json',
      text: value,
      remember: false,
      aliases: [...from.names].filter(([, name]) => !name.includes(':')),
    };
    if (composing.current) {
      onDraft(draft, from.page);
      setState({ base: from, text: value, error: 'composing' });
      onPending(true);
      return;
    }
    try {
      // Keep the user's whitespace and caret until focus leaves the field.
      const next = onCommit(
        from,
        value,
        (group.current ??= crypto.randomUUID()),
      );
      accepted.current = next;
      setState({ base: next, text: value });
      onDraft(
        draft,
        from.page,
        samePageContent(next.page, from.page) ? 'unchanged' : true,
      );
      onPending(false);
    } catch (cause) {
      onDraft(draft, from.page);
      setState({
        base: from,
        text: value,
        error: cause instanceof PageCodeError ? cause : 'conflict',
      });
      onPending(true);
    }
  }

  return (
    <section
      className="source-editor page-code"
      aria-label={t('source.editor')}
    >
      <div className="source-editor-main">
        <div className="source-toolbar">
          {format}
          <input
            type="file"
            accept=".json,application/json"
            hidden
            ref={picker}
            onChange={(event) => {
              const input = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (input) void openFile(input);
            }}
          />
          <button
            type="button"
            className="office-tool-button"
            aria-label={t('source.openJson')}
            title={t('source.openJson')}
            disabled={locked || !!error || working || !!file}
            onClick={() => picker.current?.click()}
          >
            <Icon name="import" />
          </button>
          <button
            type="button"
            className="office-tool-button"
            aria-label={t('source.exportJson')}
            title={t('source.exportJson') + ' · ' + t('source.jsonScope')}
            aria-description={t('source.jsonScope')}
            disabled={locked || !!error || working || !!file || base.readOnly}
            onClick={() => void saveFile()}
          >
            <Icon name="export" />
          </button>
          <button
            type="button"
            className="office-tool-button"
            aria-label={t('source.codeHelp')}
            title={t('source.codeHelp')}
            aria-expanded={help}
            onClick={() => setHelp(!help)}
          >
            <Icon name="info" />
          </button>
        </div>
        {recovery}
        {help && (
          <p className="source-safe">
            {t('source.codeHelp')} {t('source.jsonScope')}
          </p>
        )}
        {file && (
          <div
            className="page-import"
            role="group"
            aria-label={t('source.openJson')}
          >
            <p role="status">{t('source.jsonConfirm', { name: file.name })}</p>
            <p className="source-safe">{t('source.jsonScope')}</p>
            <div className="source-toolbar">
              <button
                type="button"
                className="button"
                onClick={() => setFile(null)}
              >
                {t('project.cancel')}
              </button>
              <button
                type="button"
                className="button primary"
                disabled={locked || !!error}
                onClick={addPage}
              >
                {t('tabs.addSheet')}
              </button>
            </div>
          </div>
        )}
        {notice && (
          <div className="source-feedback" role="alert">
            {notice}
          </div>
        )}
        <div className="source-bar">
          <bdi>{page.title}</bdi>
          {!error && !base.readOnly && (
            <span className="page-code-synced">
              <Icon name="check" />
              {t('source.synced')}
            </span>
          )}
        </div>
        <DiagramSourceField
          json
          locale={locale}
          field={field}
          text={text}
          locked={locked || base.readOnly}
          invalid={!!error && error !== 'composing'}
          invalidLine={error instanceof PageCodeError ? error.line : undefined}
          revealRequest={revealRequest}
          revealId={!error && selected ? base.names.get(selected) : undefined}
          onChange={edit}
          onComposing={(active, value) => {
            composing.current = active;
            if (!active) edit(value);
          }}
          onBlur={() => {
            group.current = null;
            setState((current) =>
              current.error ? current : synced(current.base),
            );
          }}
        />
        {base.readOnly && (
          <p className="source-safe">{t('source.codeLocked')}</p>
        )}
        {error && error !== 'composing' && (
          <>
            <div className="source-feedback" role="alert">
              {stale || error === 'conflict'
                ? t('source.codeConflict')
                : error === 'recovered'
                  ? t('source.pending')
                  : t('source.codeError', { path: error.path })}
            </div>
            <button
              type="button"
              className="button"
              onClick={() => {
                onDraft(null, base.page);
                group.current = null;
                setState(synced(pageCode(page)));
                onPending(false);
                field.current?.focus();
              }}
            >
              {t('source.codeReset')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
