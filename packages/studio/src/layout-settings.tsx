import { useAi } from './ai-context';
import { Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  bars,
  parts,
  labels,
  positions,
  edgeLabels,
  edgeNames,
  paneKeys,
  type LayoutControl,
} from './workspace-layout';
import './workspace-layout.css';
export function LayoutSettings({
  locale,
  control,
}: {
  locale: string;
  control: LayoutControl;
}) {
  const { layout, apply, failed } = control;
  const ai = useAi();
  const panes = layout.order.filter((pane) => pane !== 'chat' || ai?.active);
  const t = (key: MessageKey) => translate(locale, key);
  return (
    <section className="layout-settings" aria-label={t('nav.workspace')}>
      <div>
        <h3>{t('nav.workspace')}</h3>
        <button type="button" className="button" onClick={() => apply(null)}>
          <Icon name="refresh" />
          {t('panels.reset')}
        </button>
      </div>
      {failed && <p role="alert">{t('storage.unavailable')}</p>}
      {(['navigator', ...panes] as const).map((key) => (
        <div key={key} className="layout-row">
          <label htmlFor={'layout-' + key}>
            {key === 'navigator' ? t('office.navigation') : t(paneKeys[key])}
          </label>
          <select
            id={'layout-' + key}
            value={layout[key]}
            onChange={(event) =>
              apply({ ...layout, [key]: event.target.value })
            }
          >
            {edgeNames.map((edge) => (
              <option key={edge} value={edge}>
                {t(edgeLabels[edge])}
              </option>
            ))}
            <option value="hidden">{t('panels.hidden')}</option>
          </select>
        </div>
      ))}
      {bars.map((key) => (
        <div key={key} className="layout-row">
          <label htmlFor={'layout-' + key}>{t(labels[key])}</label>
          <select
            id={'layout-' + key}
            value={layout[key]}
            onChange={(event) =>
              apply({ ...layout, [key]: event.target.value })
            }
          >
            {positions.map((item) => (
              <option key={item} value={item}>
                {t(('panels.' + item) as MessageKey)}
              </option>
            ))}
          </select>
        </div>
      ))}
      <fieldset disabled={layout.pages === 'hidden'}>
        <legend>{t('panels.pages')}</legend>
        {parts.map((key) => (
          <label key={key} className="checkbox-label">
            <input
              type="checkbox"
              checked={layout[key]}
              onChange={(event) =>
                apply({ ...layout, [key]: event.target.checked })
              }
            />
            {t(labels[key])}
          </label>
        ))}
      </fieldset>
    </section>
  );
}
