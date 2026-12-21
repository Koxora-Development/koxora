import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import {
  pageCode,
  PageCodeError,
  samePageContent,
  type PageCode,
  type PageCodeCommit,
} from '@koxora/editor-core';
import type { Page } from '@koxora/project';
import { DiagramSourceField } from './diagram-source-field';

interface State {
  base: PageCode;
  text: string;
  error?: PageCodeError | 'conflict' | 'composing';
}

function synced(base: PageCode): State {
  return { base, text: base.text };
}

export function PageCodeEditor({
  page,
  locale,
  format,
  selected,
  locked,
  onCommit,
  onPending,
}: {
  page: Page;
  locale: string;
  format: ReactNode;
  selected: string | null;
  locked: boolean;
  onCommit: PageCodeCommit;
  onPending: (dirty: boolean) => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const [state, setState] = useState<State>(() => synced(pageCode(page)));
  const [help, setHelp] = useState(false);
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

  function edit(value: string) {
    const from = accepted.current;
    if (composing.current) {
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
      onPending(false);
    } catch (cause) {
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
        {help && <p className="source-safe">{t('source.codeHelp')}</p>}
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
                : t('source.codeError', { path: error.path })}
            </div>
            <button
              type="button"
              className="button"
              onClick={() => {
                group.current = null;
                setState(synced(pageCode(page, base)));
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
