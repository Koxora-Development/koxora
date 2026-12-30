import { useEffect, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';

export function DraftPreview({
  locale,
  text,
  busy,
  focusOnMount,
  resume,
  discard,
}: {
  locale: string;
  text: string;
  busy: boolean;
  focusOnMount: boolean;
  resume?: () => void;
  discard: () => void;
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
        aria-label={t('source.restore')}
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
          {t('source.copyDraft')}
        </button>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={discard}
        >
          {t('source.discard')}
        </button>
      </div>
      {feedback && (
        <p className="source-safe" role="status">
          {t(feedback)}
        </p>
      )}
    </>
  );
}
