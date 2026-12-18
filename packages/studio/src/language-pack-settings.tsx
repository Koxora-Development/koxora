import { useId, useRef, useState } from 'react';
import { locales, translate, type MessageKey } from '@koxora/i18n';
import {
  languagePacks,
  PackError,
  readLanguageFile,
  type PackFailure,
} from './language-packs';

export function LanguagePackSettings({
  locale,
  localePreference,
  onLocale,
  blocked,
}: {
  locale: string;
  localePreference: string;
  onLocale: (tag: string) => void;
  blocked: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<PackFailure | null>(null);
  const [notice, setNotice] = useState<'packs.added' | 'packs.removed' | null>(
    null,
  );
  const input = useRef<HTMLInputElement>(null);
  const panel = useId();
  const t = (key: MessageKey) => translate(locale, key);
  function failed(error: unknown) {
    setError(error instanceof PackError ? error.reason : 'invalid');
    setNotice(null);
  }
  async function add(file: File) {
    setReading(true);
    try {
      const payload = await readLanguageFile(file);
      if (!input.current) return;
      const tag = languagePacks.install(payload);
      setError(null);
      setNotice('packs.added');
      onLocale(tag);
    } catch (error) {
      failed(error);
    } finally {
      setReading(false);
    }
  }
  function remove(tag: string) {
    try {
      languagePacks.remove(tag);
      setError(null);
      setNotice('packs.removed');
      onLocale(tag === locale ? 'system' : localePreference);
    } catch (error) {
      failed(error);
    }
  }
  return (
    <div className="language-pack-settings">
      <button
        className="button"
        type="button"
        aria-expanded={expanded}
        aria-controls={panel}
        onClick={() => setExpanded(!expanded)}
      >
        {t('packs.manage')}
        <span aria-hidden="true">{expanded ? '−' : '+'}</span>
      </button>
      <div hidden={!expanded} id={panel}>
        <p className="settings-note">{t('packs.help')}</p>
        <input
          hidden
          ref={input}
          type="file"
          accept=".json,application/json"
          aria-label={t('packs.import')}
          disabled={reading || blocked}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void add(file);
          }}
        />
        <button
          type="button"
          className="button"
          disabled={blocked || reading}
          onClick={() => input.current?.click()}
        >
          {t('packs.import')}
        </button>
        {languagePacks.list().map((tag) => (
          <div key={tag} className="pack-row">
            <bdi lang={tag}>
              {locales[tag].label} ({tag})
            </bdi>
            <button
              type="button"
              className="button"
              disabled={blocked || reading}
              aria-label={translate(locale, 'packs.removeName', {
                language: locales[tag].label,
              })}
              onClick={() => remove(tag)}
            >
              {t('packs.remove')}
            </button>
          </div>
        ))}
        {error && <p role="alert">{t(`packs.${error}`)}</p>}
        {notice && <p role="status">{t(notice)}</p>}
      </div>
    </div>
  );
}
