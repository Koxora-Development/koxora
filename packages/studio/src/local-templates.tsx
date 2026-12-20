import { useId } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import type { LocalTemplateSummary } from '@koxora/persistence';
import { Icon } from '@koxora/ui';
import './local-templates.css';

export function LocalTemplates({
  query,
  clear,
  locale,
  busy,
  localTemplates,
  localTemplatesLoading: loading,
  localTemplatesUnavailable: unavailable,
  onUseLocal,
  onExport,
  onRemoveLocal,
}: {
  locale: string;
  busy: boolean;
  query: string;
  clear: () => void;
  localTemplates: LocalTemplateSummary[];
  localTemplatesLoading: boolean;
  localTemplatesUnavailable: boolean;
  onUseLocal: (id: string) => void;
  onExport: (item: LocalTemplateSummary) => void;
  onRemoveLocal: (item: LocalTemplateSummary) => void;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const localHeading = useId();
  const search = query.trim().toLocaleLowerCase(locale);
  const localMatches = unavailable
    ? []
    : localTemplates.filter((item) =>
        item.title.toLocaleLowerCase(locale).includes(search),
      );
  const matchCount = localMatches.length,
    localEmpty = !search && !localTemplates.length;
  const formatSavedTime = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <>
      {!unavailable && (
        <p role="status">
          {loading
            ? t('templates.loadingLocal')
            : matchCount === 1
              ? t('marketplace.single')
              : t('templates.results', { count: matchCount })}
        </p>
      )}
      {!unavailable && !loading && !matchCount && (
        <div className="template-empty">
          <p>{t(localEmpty ? 'templates.localEmpty' : 'templates.empty')}</p>
          {!localEmpty && (
            <button className="button" onClick={clear}>
              {t('templates.clear')}
            </button>
          )}
        </div>
      )}
      {localMatches.length > 0 && (
        <section className="template-local" aria-labelledby={localHeading}>
          <h2 id={localHeading}>{t('templates.category.local')}</h2>
          <ul className="template-grid local-template-list">
            {localMatches.map((item) => (
              <li className="template-card" key={item.id}>
                <Icon name="file" />
                <div>
                  <h3>{item.title}</h3>
                  <p className="template-local-meta">
                    {t('project.structure', {
                      documents: item.documents,
                      pages: item.pages,
                    })}
                    <br />
                    <time dateTime={item.updatedAt}>
                      {t('templates.savedOn', {
                        date: formatSavedTime.format(new Date(item.updatedAt)),
                      })}
                    </time>
                  </p>
                </div>
                <div className="template-card-actions">
                  <button
                    aria-label={t('templates.useNamed', { title: item.title })}
                    className="button primary"
                    disabled={busy || loading}
                    onClick={() => onUseLocal(item.id)}
                  >
                    {t('templates.use')}
                  </button>
                  <button
                    className="button"
                    disabled={busy || loading}
                    aria-label={t('marketplace.exportNamed', {
                      title: item.title,
                    })}
                    onClick={() => onExport(item)}
                  >
                    <Icon name="export" />
                    {t('marketplace.export')}
                  </button>
                  <button
                    aria-label={t('templates.removeNamed', {
                      title: item.title,
                    })}
                    className="icon-button"
                    title={t('templates.removeTitle')}
                    disabled={busy || loading}
                    onClick={() => onRemoveLocal(item)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
