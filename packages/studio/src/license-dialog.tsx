import { useState } from 'react';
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
  const sourceUrl = import.meta.env.KOXORA_SOURCE_URL;
  return (
    <Dialog
      title={translate(locale, 'license.title')}
      className="license-dialog"
      onCancel={onClose}
    >
      <p>{translate(locale, 'license.studio')}</p>
      <pre tabIndex={0}>{license}</pre>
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
