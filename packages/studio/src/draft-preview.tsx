import { useEffect, useRef, useState, type ReactNode } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';

export function DraftPreview({
  locale,
  text,
  busy,
  focusOnMount,
  resume,
  raw,
  children,
}: {
  locale: string;
  text: string;
  busy: boolean;
  focusOnMount: boolean;
  resume?: () => void;
  raw?: boolean;
  children: ReactNode;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const field = useRef<HTMLTextAreaElement>(null);
  const [feedback, setFeedback] = useState<MessageKey | null>(null);
  const [copying, setCopying] = useState(false);
  useEffect(() => {
    if (focusOnMount) field.current?.focus();
  }, [focusOnMount]);

  async function copy() {
    if (busy || copying) return;
    const preview = field.current;
    const active = document.activeElement;
    setCopying(true);
    setFeedback(null);
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('source.draftCopied');
    } catch {
      // Some offline webviews have no clipboard API. Keep native Copy
      // available and never select the next draft after a delayed denial.
      if (
        !preview?.isConnected ||
        field.current !== preview ||
        document.activeElement !== active
      )
        return;
      preview.focus();
      preview.select();
      setFeedback('source.copyDraftManually');
    } finally {
      setCopying(false);
    }
  }

  return (
    <>
      <textarea
        ref={field}
        dir="ltr"
        readOnly
        rows={3}
        value={text}
        aria-label={t(raw ? 'source.rawDraft' : 'source.restore')}
      />
      <div className="source-actions">
        {resume && (
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={resume}
          >
            {t('source.recoverDraft')}
          </button>
        )}
        <button
          type="button"
          className="button"
          aria-disabled={busy || copying}
          onClick={() => void copy()}
        >
          {t(raw ? 'source.copyRawDraft' : 'source.copyDraft')}
        </button>
        {children}
      </div>
      {feedback && (
        <p className="source-safe" role="status">
          {t(feedback)}
        </p>
      )}
    </>
  );
}

export function RawDraftReview({
  locale,
  text,
  focusOnMount,
  busy,
  close,
  discard,
}: {
  locale: string;
  text: string;
  focusOnMount: boolean;
  busy: boolean;
  close: () => void;
  discard: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [confirming, setConfirming] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (confirming) cancel.current?.focus();
    else if (returning.current) remove.current?.focus();
    returning.current = false;
  }, [confirming]);

  function back() {
    if (busy) return;
    if (!confirming) return close();
    returning.current = true;
    setConfirming(false);
  }

  return (
    <div
      className="source-raw-review"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        back();
      }}
    >
      <p className="source-safe">{t('source.rawDraftHint')}</p>
      <DraftPreview
        text={text}
        locale={locale}
        busy={busy}
        focusOnMount={focusOnMount}
        raw
      >
        {!confirming && (
          <button
            ref={remove}
            type="button"
            className="button"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            {t('source.removeRawDraft')}
          </button>
        )}
      </DraftPreview>
      {confirming && <p role="alert">{t('source.confirmRawDraft')}</p>}
      <div className="source-actions">
        <button
          type="button"
          className="button"
          ref={cancel}
          disabled={busy}
          onClick={back}
        >
          {t('project.cancel')}
        </button>
        {confirming && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={discard}
          >
            {t('source.removeRawDraftNow')}
          </button>
        )}
      </div>
    </div>
  );
}
