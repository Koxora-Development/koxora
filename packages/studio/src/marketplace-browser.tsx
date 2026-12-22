import { useEffect, useState, useRef, type ReactNode, type Ref } from 'react';
import { locales, translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import {
  marketplaceTemplateStatus,
  type LocalTemplateSummary,
} from '@koxora/persistence';
import {
  fetchCatalog,
  projectTemplateSource,
  sameLanguage,
  previewImage,
  type Catalog,
  type Offer,
} from './marketplace';
import { themeName, samePalette, type InstalledTheme } from './palette-library';
import { interfaceColors, type PersonalPalette } from './interface-colors';
import { openExternalLink } from './external-links';
import { favoriteId, useFavorites } from './marketplace-favorites';
import { languagePacks } from './language-packs';
import './marketplace-browser.css';

type ProjectOffer = Extract<Offer, { kind: 'project' }>;
function ProjectPreview({ item }: { item: ProjectOffer }) {
  const container = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    function load() {
      void previewImage(item.preview, controller.signal)
        .then((value) => {
          if (!controller.signal.aborted) setSrc(value);
        })
        .catch(() => {
          /* The listing and verified file still work without artwork. */
        });
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        load();
      },
      { rootMargin: '480px' },
    );
    if (container.current) observer.observe(container.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [item]);
  return (
    <div className="market-art" ref={container}>
      {src ? (
        <img src={src} width="800" height="400" alt="" />
      ) : (
        <Icon name="layers" />
      )}
    </div>
  );
}

function InstalledLanguage({
  item,
  locale,
  busy,
  onActivate,
  name,
}: {
  item: Extract<Offer, { kind: 'language' }>;
  locale: string;
  busy: boolean;
  onActivate: (tag: string) => void;
  name: string;
}) {
  const dictionary = locales[item.locale];
  const [matches, setMatches] = useState<boolean>();
  useEffect(() => {
    let current = true;
    void sameLanguage(item, dictionary)
      .catch(() => false)
      .then((match) => {
        if (current) setMatches(match);
      });
    return () => {
      current = false;
    };
  }, [dictionary, item]);
  if (matches === false)
    return (
      <small role="status">{translate(locale, 'marketplace.conflict')}</small>
    );
  const active = item.locale === locale;
  const label = translate(
    locale,
    active ? 'marketplace.installed' : 'marketplace.activate',
  );
  return (
    <button
      type="button"
      className="button market-get"
      aria-label={label + ' · ' + name}
      disabled={busy || active || !matches}
      onClick={() => onActivate(item.locale)}
    >
      {matches ? label : '…'}
    </button>
  );
}

type Filter =
  'favorites' | 'local' | 'all' | 'projects' | 'languages' | 'appearances';
export function MarketplaceBrowser({
  locale,
  busy,
  flatpak,
  templates,
  appearance,
  themes,
  onActivateTheme,
  onRemoveTheme,
  dark,
  onImport,
  titleRef,
  onGet,
  onActivate,
  onRemoveLanguage,
  onLocal,
  local,
  onBack,
}: {
  locale: string;
  busy: boolean;
  flatpak: boolean;
  templates: LocalTemplateSummary[];
  appearance?: PersonalPalette;
  themes: InstalledTheme[];
  onRemoveTheme: (theme: InstalledTheme) => void;
  onActivateTheme: (theme: InstalledTheme) => void;
  dark: boolean;
  onImport: (file: File, clear: () => void, languageOnly: boolean) => void;
  titleRef: Ref<HTMLHeadingElement>;
  onActivate: (locale: string) => void;
  onRemoveLanguage: (locale: string) => void;
  onGet: (item: Offer) => void;
  onLocal: () => void;
  local: (query: string, clear: () => void) => ReactNode;
  onBack: () => void;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [failed, setFailed] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [linkFailed, setLinkFailed] = useState(false);
  const favorites = useFavorites();
  const onlyFavorites = filter === 'favorites';
  const languageOnly = filter === 'languages';
  const importLabel = t(languageOnly ? 'packs.import' : 'marketplace.fromFile');
  const languageNames = new Intl.DisplayNames(locale, { type: 'language' });
  const base = locale.split('-')[0];
  const german = base === 'de';
  const web = 'https://koxora.app/' + (german ? 'de' : 'en') + '/marketplace/';
  useEffect(() => {
    if (flatpak) return;
    const controller = new AbortController();
    void fetchCatalog(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setCatalog(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [revision, flatpak]);
  function refresh() {
    setCatalog(null);
    setFailed(false);
    setRevision((n) => n + 1);
  }
  const data = flatpak ? null : catalog;
  const variants = new Map<string, ProjectOffer>();
  const appearances: Extract<Offer, { kind: 'appearance' }>[] = [];
  const languages: Extract<Offer, { kind: 'language' }>[] = [];
  const available = new Set<string>();
  for (const item of data?.items ?? []) {
    const id = favoriteId(item);
    available.add(id);
    if (onlyFavorites && !favorites.values.has(id)) continue;
    if (item.kind === 'appearance') {
      appearances.push(item);
      continue;
    }
    if (item.kind === 'language') {
      languages.push(item);
      continue;
    }
    const projectKey = item.publisher.id + '/' + item.id;
    const prior = variants.get(projectKey);
    if (
      !prior ||
      item.locale === locale ||
      (item.locale === base && prior.locale !== locale) ||
      (item.locale === 'en' && prior.locale !== locale && prior.locale !== base)
    )
      variants.set(projectKey, item);
  }
  const terms = query.trim().toLocaleLowerCase(locale).split(/\s+/);
  const matches = (text: string) =>
    terms.every((term) => text.toLocaleLowerCase(locale).includes(term));
  // The local list is independent of the catalog, including in the Flatpak.
  const localLanguages = languageOnly
    ? languagePacks
        .list()
        .filter((tag) =>
          matches([tag, locales[tag].label, languageNames.of(tag)].join(' ')),
        )
    : [];
  const projects =
    !onlyFavorites && filter !== 'all' && filter !== 'projects'
      ? []
      : [...variants.values()].filter((item) =>
          matches(item.title + ' ' + item.locale + ' ' + item.publisher.name),
        );
  const packs =
    !onlyFavorites && filter !== 'all' && filter !== 'languages'
      ? []
      : languages
          .filter((item) =>
            matches(
              [
                item.locale,
                item.label,
                languageNames.of(item.locale),
                item.preview,
                item.publisher.name,
              ].join(' '),
            ),
          )
          .sort(
            (a, b) =>
              Number(b.locale.split('-')[0] === base) -
              Number(a.locale.split('-')[0] === base),
          );
  const localThemes =
    filter === 'appearances'
      ? themes.filter((theme) => matches(themeName(themes, theme)))
      : [];
  const styles =
    onlyFavorites || filter === 'all' || filter === 'appearances'
      ? appearances.filter((item) =>
          matches(item.preview.name + ' ' + item.publisher.name),
        )
      : [];
  const missing =
    onlyFavorites && (failed || flatpak || data)
      ? [...favorites.values].filter(
          ([id, title]) => !available.has(id) && matches(title),
        )
      : [];
  function star(id: string, title: string) {
    const saved = favorites.values.has(id);
    const label = t(saved ? 'marketplace.unstar' : 'marketplace.star', {
      title,
    });
    return (
      <button
        type="button"
        className="icon-button market-star"
        aria-label={label}
        title={label}
        aria-pressed={saved}
        onClick={() => favorites.toggle(id, title)}
      >
        <Icon name="star" />
      </button>
    );
  }
  function attribution(item: Offer) {
    const { name, status } = item.publisher;
    return (
      <details className="market-credit">
        <summary>
          <bdi>{t('marketplace.by', { name })}</bdi>
          {status !== 'community' && (
            <span className="market-badge" data-status={status}>
              <Icon name="shield" />
              {t(`marketplace.${status}`)}
            </span>
          )}
          <Icon name="info" />
        </summary>
        <p>{t(`marketplace.${status}Info`)}</p>
        <small>
          <bdi>{item.file}</bdi>
          {' · '}
          {item.bytes.toLocaleString(locale)}
          {' B'}
        </small>
      </details>
    );
  }
  function action(item: Offer, name: string) {
    if (item.kind === 'language' && Object.hasOwn(locales, item.locale)) {
      return (
        <InstalledLanguage
          key={item.sha256}
          item={item}
          name={name}
          locale={locale}
          busy={busy}
          onActivate={onActivate}
        />
      );
    }
    const template =
      item.kind === 'project'
        ? marketplaceTemplateStatus(templates, projectTemplateSource(item))
        : undefined;
    const theme =
      item.kind === 'appearance'
        ? themes.find(({ original }) => samePalette(original, item.preview))
        : undefined;
    const installed =
      template === 'saved' ||
      (theme && samePalette(appearance, theme.original));
    const label = t(
      template === 'saved'
        ? 'marketplace.templateSaved'
        : template === 'update'
          ? 'marketplace.getTemplateUpdate'
          : installed
            ? 'marketplace.installed'
            : theme
              ? 'marketplace.activate'
              : item.kind === 'project'
                ? 'marketplace.getProject'
                : item.kind === 'language'
                  ? 'marketplace.install'
                  : 'marketplace.apply',
    );
    return (
      <button
        type="button"
        className="button market-get"
        aria-label={label + ' · ' + name}
        disabled={busy || installed}
        onClick={() => (theme ? onActivateTheme(theme) : onGet(item))}
      >
        {!installed && !theme && <Icon name="import" />}
        {label}
      </button>
    );
  }
  return (
    <div className="market-browser">
      <header className="market-title">
        <div>
          <h1 tabIndex={-1} ref={titleRef}>
            {t('marketplace.title')}
          </h1>
          <button
            className="market-source"
            onClick={() => {
              void openExternalLink(web).catch(() => setLinkFailed(true));
            }}
          >
            {new URL(web).hostname} <Icon name="arrow" />
          </button>
        </div>
        <div className="market-tools">
          <label className="market-search">
            <Icon name="search" />
            <input
              type="search"
              aria-label={t('marketplace.search')}
              placeholder={t('marketplace.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {!flatpak && filter !== 'local' && (
            <button
              className="icon-button"
              disabled={busy || (!catalog && !failed)}
              title={t('marketplace.refresh')}
              aria-label={t('marketplace.refresh')}
              onClick={refresh}
            >
              <Icon name="refresh" />
            </button>
          )}
        </div>
      </header>
      <div className="market-toolbar">
        <div role="group" aria-label={t('templates.category')}>
          {(
            [
              'all',
              'favorites',
              'projects',
              'languages',
              'appearances',
            ] as const
          ).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={key === filter}
              onClick={() => {
                if (filter === 'local') setQuery('');
                setFilter(key);
              }}
            >
              {key === 'favorites' && <Icon name="star" />}
              {t(`marketplace.${key}`)}
            </button>
          ))}
        </div>
        <button
          className="market-library"
          disabled={busy}
          aria-pressed={filter === 'local'}
          onClick={() => {
            setFilter('local');
            setQuery('');
            onLocal();
          }}
        >
          <Icon name="layers" />
          {t('templates.category.local')}
        </button>
      </div>
      <div className="market-files">
        <input
          type="file"
          hidden
          ref={picker}
          accept={languageOnly ? '.json,application/json' : '.json,.koxora'}
          aria-label={importLabel}
          disabled={busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file) onImport(file, () => setQuery(''), languageOnly);
          }}
        />
        <button
          ref={importButton}
          className="button subtle"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          <Icon name="import" />
          {importLabel}
        </button>
        <button
          className="button subtle market-back"
          disabled={busy}
          onClick={onBack}
        >
          {t('templates.back')}
        </button>
      </div>
      {localThemes.length > 0 && (
        <section
          className="market-local-languages"
          aria-label={t('marketplace.installedThemes')}
        >
          <h2>{t('marketplace.installedThemes')}</h2>
          {localThemes.map((theme) => {
            const active = samePalette(appearance, theme.original);
            const action = t(
              active ? 'marketplace.installed' : 'marketplace.activate',
            );
            return (
              <div
                className="market-language-row"
                key={JSON.stringify(theme.original)}
              >
                <bdi>{themeName(themes, theme)}</bdi>
                <button
                  type="button"
                  className="button subtle"
                  disabled={busy || active}
                  aria-label={action + ' · ' + themeName(themes, theme)}
                  onClick={() => onActivateTheme(theme)}
                >
                  {action}
                </button>
                <button
                  type="button"
                  className="button subtle"
                  disabled={busy}
                  aria-label={
                    t('packs.remove') + ' · ' + themeName(themes, theme)
                  }
                  onClick={() => {
                    onRemoveTheme(theme);
                    importButton.current?.focus();
                  }}
                >
                  {t('packs.remove')}
                </button>
              </div>
            );
          })}
        </section>
      )}
      {languageOnly && (
        <section
          className="market-local-languages"
          aria-label={t('packs.manage')}
        >
          <h2>{t('packs.manage')}</h2>
          <small>{t('packs.help')}</small>
          {localLanguages.map((tag) => {
            const language = locales[tag].label;
            const active = tag === locale;
            const action = t(
              active ? 'marketplace.installed' : 'marketplace.activate',
            );
            return (
              <div className="market-language-row" key={tag}>
                <bdi lang={tag}>
                  {language} ({tag})
                </bdi>
                <button
                  type="button"
                  className="button subtle"
                  disabled={busy || active}
                  aria-label={action + ' · ' + language}
                  onClick={() => onActivate(tag)}
                >
                  {action}
                </button>
                <button
                  type="button"
                  className="button subtle"
                  disabled={busy}
                  aria-label={t('packs.removeName', { language })}
                  onClick={() => {
                    onRemoveLanguage(tag);
                    importButton.current?.focus();
                  }}
                >
                  {t('packs.remove')}
                </button>
              </div>
            );
          })}
        </section>
      )}
      {favorites.failed && <p role="alert">{t('marketplace.starFailure')}</p>}
      {linkFailed && <p role="alert">{t('marketplace.failed')}</p>}
      {filter === 'local' ? (
        local(query, () => setQuery(''))
      ) : flatpak || failed ? (
        <div className="market-status">
          <p role={flatpak ? 'status' : 'alert'}>
            {t(flatpak ? 'marketplace.offline' : 'marketplace.fallback')}
          </p>
          {!flatpak && (
            <button className="button" disabled={busy} onClick={refresh}>
              <Icon name="refresh" />
              {t('templates.retry')}
            </button>
          )}
        </div>
      ) : !data ? (
        <p role="status">{t('marketplace.loading')}</p>
      ) : (
        <>
          {!!projects.length && (
            <section>
              <h2>{t('marketplace.projects')}</h2>
              <div className="market-grid">
                {projects.map((item) => (
                  <article
                    key={item.publisher.id + '/' + item.id}
                    className="market-tile"
                  >
                    {star(favoriteId(item), item.title)}
                    <ProjectPreview key={item.preview.sha256} item={item} />
                    <div className="market-info">
                      <div>
                        <h3>
                          <bdi>{item.title}</bdi>
                        </h3>
                        <small>
                          {t('marketplace.details', {
                            locale: item.locale.toUpperCase(),
                            size: Math.ceil(item.bytes / 1024),
                          })}
                        </small>
                      </div>
                      {action(item, item.title)}
                    </div>
                    {attribution(item)}
                  </article>
                ))}
              </div>
            </section>
          )}
          {!!packs.length && (
            <section>
              <h2>{t('marketplace.languages')}</h2>
              <div className="market-grid market-packs">
                {packs.map((item) => {
                  const name =
                    item.label ?? languageNames.of(item.locale) ?? item.locale;
                  return (
                    <article className="market-tile" key={item.locale}>
                      {star(favoriteId(item), name)}
                      <div className="market-sample" lang={item.locale}>
                        <span>{item.locale}</span>
                        <bdi>{item.preview}</bdi>
                      </div>
                      <div className="market-info">
                        <div>
                          <h3>{name}</h3>
                          <small>
                            {t('marketplace.messages', {
                              count: item.count.toLocaleString(locale),
                            })}
                          </small>
                        </div>
                        {action(item, name)}
                      </div>
                      {attribution(item)}
                    </article>
                  );
                })}
              </div>
            </section>
          )}
          {!!styles.length && (
            <section>
              <h2>{t('marketplace.appearances')}</h2>
              <div className="market-grid market-packs">
                {styles.map((item) => {
                  const colors = interfaceColors(item.preview, dark);
                  return (
                    <article
                      className="market-tile"
                      key={item.publisher.id + '/' + item.id}
                    >
                      {star(favoriteId(item), item.preview.name)}
                      <div
                        className="market-style"
                        aria-hidden="true"
                        style={{
                          background: colors.surface,
                          color: colors.accent,
                        }}
                      >
                        <div
                          style={{
                            background: colors['surface-muted'],
                            borderColor: colors.line,
                          }}
                        >
                          <i />
                          <i />
                          <i />
                          <span style={{ background: colors['accent-soft'] }}>
                            <Icon name="layers" />
                          </span>
                          <span
                            style={{
                              background: colors.primary,
                              color: colors['primary-ink'],
                            }}
                          >
                            <Icon name="plus" />
                          </span>
                        </div>
                      </div>
                      <div className="market-info">
                        <h3>
                          <bdi>{item.preview.name}</bdi>
                        </h3>
                        {action(item, item.preview.name)}
                      </div>
                      {attribution(item)}
                    </article>
                  );
                })}
              </div>
            </section>
          )}
          {!projects.length &&
            !packs.length &&
            !localLanguages.length &&
            !localThemes.length &&
            !styles.length &&
            !missing.length && (
              <p role="status">
                {t(
                  onlyFavorites && !favorites.values.size
                    ? 'marketplace.noFavorites'
                    : 'marketplace.empty',
                )}
              </p>
            )}
        </>
      )}
      {!!missing.length && (
        <section>
          <h2>{t('marketplace.unavailableFavorites')}</h2>
          <ul className="market-missing">
            {missing.map(([id, title]) => (
              <li key={id}>
                {star(id, title)}
                <bdi>{title}</bdi>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
