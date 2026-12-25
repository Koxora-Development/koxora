import { useId, type ReactNode } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import type { LocalTemplateSummary } from '@koxora/persistence';
import { Icon } from '@koxora/ui';
import './local-templates.css';

export interface TemplateActions {
  onUseLocal: (id: string) => void;
  onExport: (item: LocalTemplateSummary) => void;
  onRemoveLocal: (item: LocalTemplateSummary) => void;
}

export function LocalTemplates({
  locale,
  busy,
  items,
  preview,
  footer,
  actions,
}: {
  locale: string;
  busy: boolean;
  items: LocalTemplateSummary[];
  preview: (item: LocalTemplateSummary) => ReactNode;
  footer: (item: LocalTemplateSummary, actions: ReactNode) => ReactNode;
  actions: TemplateActions;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const heading = useId();
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <section className="template-local" aria-labelledby={heading}>
      <div className="template-local-heading">
        <h2 id={heading}>{t('marketplace.projects')}</h2>
        <span role="status" aria-atomic="true">
          {items.length === 1
            ? t('marketplace.single')
            : t('templates.results', { count: items.length })}
        </span>
      </div>
      <div className="market-grid">
        {items.map((item) => (
          <article className="template-card market-tile" key={item.id}>
            {preview(item)}
            <div className="market-info">
              <div>
                <h3>
                  <bdi>{item.title}</bdi>
                </h3>
                <small>
                  {t('project.structure', {
                    documents: item.documents,
                    pages: item.pages,
                  })}
                  <br />
                  <time dateTime={item.updatedAt}>
                    {t('templates.savedOn', {
                      date: date.format(new Date(item.updatedAt)),
                    })}
                  </time>
                </small>
              </div>
              <button
                className="button market-get"
                aria-label={t('templates.useNamed', { title: item.title })}
                disabled={busy}
                onClick={() => actions.onUseLocal(item.id)}
              >
                {t('templates.use')}
              </button>
            </div>
            {footer(
              item,
              <>
                <button
                  className="icon-button"
                  disabled={busy}
                  title={t('marketplace.export')}
                  aria-label={t('marketplace.exportNamed', {
                    title: item.title,
                  })}
                  onClick={() => actions.onExport(item)}
                >
                  <Icon name="export" />
                </button>
                <button
                  className="icon-button market-remove"
                  disabled={busy}
                  title={t('templates.removeTitle')}
                  aria-label={t('templates.removeNamed', { title: item.title })}
                  onClick={() => actions.onRemoveLocal(item)}
                >
                  <Icon name="trash" />
                </button>
              </>,
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
