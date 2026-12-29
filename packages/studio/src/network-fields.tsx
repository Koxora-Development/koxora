import type { MessageKey } from '@koxora/i18n';
import { networkMedia, type LinkDetails } from '@koxora/project';
import { change } from './network-drafts';

export type Translate = (
  key: MessageKey,
  values?: Record<string, string | number>,
) => string;
export function LinkFields({
  t,
  value,
  update,
}: {
  t: Translate;
  value: LinkDetails;
  update: (v: LinkDetails) => void;
}) {
  return (
    <>
      <label>
        {t('network.medium')}
        <select
          value={value.medium ?? ''}
          onChange={(e) =>
            update(change(value, 'medium', e.currentTarget.value))
          }
        >
          <option value="">—</option>
          {networkMedia.map((m) => (
            <option key={m} value={m}>
              {t(('network.' + m) as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('network.speed')}
        <input
          type="text"
          inputMode="numeric"
          maxLength={16}
          value={value.speed ?? ''}
          onChange={(e) =>
            update(change(value, 'speed', e.currentTarget.value, true))
          }
        />
      </label>
    </>
  );
}
