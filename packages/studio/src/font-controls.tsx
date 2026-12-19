import { useId, useRef, useState, useSyncExternalStore } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  isFontFamily,
  isLocalFontId,
  TEXT_FONT_KEYS,
  type FontFamily,
  type LocalFontId,
} from '@koxora/project';
import { fontStack } from '@koxora/editor-core';
import {
  FontError,
  importLocalFont,
  localFontSnapshot,
  removeLocalFont,
  subscribeToFonts,
} from './local-fonts';
import { searchText } from './search-text';
import './font-controls.css';

function useFontOptions(locale: string) {
  const { fonts, unreadable } = useSyncExternalStore(
    subscribeToFonts,
    localFontSnapshot,
  );
  const list: FontFamily[] = [
    ...fonts.map((font) => font.id),
    ...TEXT_FONT_KEYS,
  ];
  function label(key: FontFamily) {
    if (!isLocalFontId(key)) return translate(locale, `text.family.${key}`);
    const match = fonts.find((font) => font.id === key);
    const id = key.slice(-8);
    if (!match) return translate(locale, 'fonts.missing', { id });
    const repeated = fonts.some(
      (font) => font.name === match.name && font.id !== key,
    );
    return translate(locale, 'fonts.name', {
      name: repeated ? `${match.name} · ${id}` : match.name,
    });
  }
  return { list, label, unreadable };
}

export function FontLabel({
  locale,
  value,
}: {
  locale: string;
  value: FontFamily;
}) {
  const { label } = useFontOptions(locale);
  return label(value);
}

type FontField = {
  locale: string;
  value?: FontFamily;
  onChange: (font: FontFamily) => void;
};

/** Keep the native menu in batch properties, including mixed or unavailable values. */
export function FontSelect({ locale, value, onChange }: FontField) {
  const { list, label } = useFontOptions(locale);
  return (
    <label>
      {translate(locale, 'text.family')}
      <select
        aria-label={translate(locale, 'text.family')}
        value={value ?? ''}
        onChange={(event) => {
          if (isFontFamily(event.currentTarget.value))
            onChange(event.currentTarget.value);
        }}
      >
        {!value && (
          <option value="" disabled>
            {translate(locale, 'format.mixed')}
          </option>
        )}
        {value && !list.includes(value) && (
          <option value={value} disabled>
            {label(value)}
          </option>
        )}
        {list.map((key) => (
          <option value={key} key={key} style={{ fontFamily: fontStack(key) }}>
            {label(key)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FontChoices({
  locale,
  value,
  onChange,
  search,
  resetSearch,
}: FontField & { search: string; resetSearch: () => void }) {
  const t = (key: MessageKey) => translate(locale, key);
  const { list, label, unreadable } = useFontOptions(locale);
  const input = useRef<HTMLInputElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const description = useId();
  const [removing, setRemoving] = useState<LocalFontId | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{
    error: boolean;
    text: string;
  } | null>(null);
  const query = searchText(locale, search.trim());

  async function change(fileOrId: File | LocalFontId) {
    setPending(true);
    setRemoving(null);
    setMessage(null);
    try {
      if (typeof fileOrId === 'string') {
        await removeLocalFont(fileOrId);
        setMessage({ error: false, text: t('fonts.removed') });
      } else {
        const name = await importLocalFont(fileOrId);
        resetSearch();
        choices.current?.scrollTo(0, 0);
        setMessage({
          error: false,
          text: translate(locale, 'fonts.ready', { name }),
        });
      }
    } catch (error) {
      const reason = error instanceof FontError ? error.reason : 'storage';
      setMessage({ error: true, text: t(`fonts.${reason}`) });
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <div role="group" ref={choices} aria-label={t('text.family')}>
        {list
          .filter((key) => searchText(locale, label(key)).includes(query))
          .map((key) => (
            <div className="font-option" key={key}>
              <button
                type="button"
                style={{ fontFamily: fontStack(key) }}
                aria-pressed={key === value}
                onClick={() => onChange(key)}
              >
                {label(key)}
              </button>
              {isLocalFontId(key) && (
                <button
                  type="button"
                  className="font-remove"
                  disabled={pending}
                  aria-label={translate(locale, 'fonts.remove', {
                    name: label(key),
                  })}
                  title={translate(locale, 'fonts.remove', {
                    name: label(key),
                  })}
                  onClick={() => {
                    setMessage(null);
                    setRemoving(key);
                  }}
                >
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
          ))}
      </div>
      <div className="font-actions">
        {removing ? (
          <>
            <p>
              {translate(locale, 'fonts.remove', { name: label(removing) })}
            </p>
            <button type="button" onClick={() => void change(removing)}>
              {t('fonts.confirm')}
            </button>
            <button type="button" onClick={() => setRemoving(null)}>
              {t('project.cancel')}
            </button>
          </>
        ) : (
          <>
            <input
              ref={input}
              hidden
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              aria-label={t('fonts.import')}
              disabled={pending}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void change(file);
              }}
            />
            <button
              type="button"
              disabled={pending}
              aria-describedby={description}
              onClick={() => input.current?.click()}
            >
              {t('fonts.import')}
            </button>
          </>
        )}
        {message ? (
          <p role={message.error ? 'alert' : 'status'}>{message.text}</p>
        ) : (
          unreadable && <p role="alert">{t('fonts.unreadable')}</p>
        )}
        <p className="field-help" id={description}>
          {t('fonts.help')}
        </p>
      </div>
    </>
  );
}
