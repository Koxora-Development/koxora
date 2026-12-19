import { useState, useEffect } from 'react';
import { BUNDLED_FONT_KEYS } from '@koxora/project';
import { externalLibraries } from '@koxora/editor-core';
import { libraryName } from './external-symbols';
import { translate } from '@koxora/i18n';
import { Dialog } from '@koxora/ui';
import license from '../../../LICENSE?raw';
import { openExternalLink } from './external-links';

export function LicenseDialog({
  locale,
  onClose,
}: {
  locale: string;
  onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const notices = new Map([
    ['external-icons', translate(locale, 'palette.externalLibraries')],
    ['tabler-icons', translate(locale, 'palette.category.tabler-devices')],
    ...externalLibraries
      .filter((id) => id !== 'iconoir-solid')
      .map((id) =>
        id === 'iconoir-regular'
          ? (['iconoir', 'Iconoir'] as const)
          : ([id, libraryName(locale, id)] as const),
      ),
    ...BUNDLED_FONT_KEYS.map(
      (id) => ['font-' + id, translate(locale, `text.family.${id}`)] as const,
    ),
  ]);
  const [notice, setNotice] = useState('');
  const [document, setDocument] = useState<{ id: string; text: string }>();
  useEffect(() => {
    if (!notice) return;
    const controller = new AbortController();
    void fetch('/licenses/' + notice + '.txt', { signal: controller.signal })
      .then((response) => (response.ok ? response.text() : Promise.reject()))
      .then((text) => setDocument({ id: notice, text }))
      .catch(() => {
        if (!controller.signal.aborted) setDocument({ id: notice, text: '' });
      });
    return () => controller.abort();
  }, [notice]);
  const sourceUrl = import.meta.env.KOXORA_SOURCE_URL;
  return (
    <Dialog
      title={translate(locale, 'license.title')}
      className="license-dialog"
      onCancel={onClose}
    >
      <p>{translate(locale, 'license.studio')}</p>
      <label>
        {translate(locale, 'palette.externalLicense')}
        <select
          value={notice}
          onChange={(event) => {
            const id = event.currentTarget.value;
            setNotice(notices.has(id) ? id : '');
          }}
        >
          <option value="">{translate(locale, 'app.name')}</option>
          {[...notices].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <pre
        key={notice}
        tabIndex={0}
        aria-busy={!!notice && document?.id !== notice}
      >
        {!notice
          ? license
          : document?.id === notice
            ? document.text || translate(locale, 'links.failed')
            : null}
      </pre>
      {failed && (
        <p role="alert">
          {translate(locale, 'links.failed')} {sourceUrl}
        </p>
      )}
      <div className="dialog-actions">
        <button
          className="button"
          onClick={() => {
            setFailed(false);
            void openExternalLink(sourceUrl).catch(() => setFailed(true));
          }}
        >
          {translate(locale, 'license.source')}
        </button>
        <button className="button primary" onClick={onClose}>
          {translate(locale, 'office.close')}
        </button>
      </div>
    </Dialog>
  );
}
