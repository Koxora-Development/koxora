import {
  receipt,
  newer,
  sourceUrl,
  type Receipt,
} from './marketplace-revisions';
import { LocalTemplates, type TemplateActions } from './local-templates';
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
  languageIdentity,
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

type LanguageOffer = Extract<Offer, { kind: 'language' }>;
type ThemeOffer = Extract<Offer, { kind: 'appearance' }>;

// Show an official byline only for the exact installed dictionary. A different
// file using the same locale remains local and cannot be overwritten.
function useLanguageChecks(installed: string, generation: number) {
  type Check = {
    dictionary: (typeof locales)[string];
    file?: Awaited<ReturnType<typeof languageIdentity>>;
  };
  const [results, setResults] = useState(new Map<string, Check>());
  useEffect(() => {
    let current = true;
    const checks = new Map<string, Check>();
    const tasks = installed
      .split(',')
      .filter(Boolean)
      .map(async (tag) => {
        const dictionary = locales[tag];
        const file = await languageIdentity(dictionary).catch(() => undefined);
        checks.set(tag, { dictionary, file });
      });
    void Promise.all(tasks).then(() => {
      if (current) setResults(checks);
    });
    return () => {
      current = false;
    };
  }, [installed, generation]);
  return (tag: string) => {
    const checked = results.get(tag);
    return checked?.dictionary === locales[tag] ? checked : undefined;
  };
}

function templateFavorite(item: LocalTemplateSummary) {
  const key = item.marketplace?.key;
  return key && 'project/' + key.slice(0, key.lastIndexOf('/'));
}

type Filter = 'favorites' | 'all' | 'projects' | 'languages' | 'appearances';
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
  onRestore,
  onActivate,
  onRemoveLanguage,
  onLocal,
  templatesLoading,
  templatesUnavailable,
  templateActions,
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
  onImport: (
    file: File,
    added: (kind: Offer['kind']) => void,
    languageOnly: boolean,
  ) => void;
  titleRef: Ref<HTMLHeadingElement>;
  onActivate: (locale: string) => void;
  onRemoveLanguage: (locale: string, name: string) => void;
  onRestore: (tag: string) => void;
  onGet: (item: Offer) => void;
  onLocal: () => void;
  templatesLoading: boolean;
  templatesUnavailable: boolean;
  templateActions: TemplateActions;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [failed, setFailed] = useState(false);
  const activeCategory = useRef<HTMLButtonElement>(null);
  const lastAction = useRef<HTMLElement | null>(null);
  // A downloaded, removed or unstarred card can disappear while a dialog
  // has focus. Leave the user on the current filter when that happens.
  useEffect(() => {
    if (busy || !lastAction.current || lastAction.current.isConnected) return;
    lastAction.current = null;
    if (document.activeElement === document.body)
      activeCategory.current?.focus();
  });
  const picker = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  const [library, setLibrary] = useState(false);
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
  const tags = languagePacks.list();
  const verification = useLanguageChecks(
    tags.join(','),
    languagePacks.generation(),
  );
  const terms = query.trim().toLocaleLowerCase(locale).split(/\s+/);
  const matches = (text: string) =>
    terms.every((term) => text.toLocaleLowerCase(locale).includes(term));
  const category = (kind: Filter) =>
    onlyFavorites || filter === 'all' || filter === kind;
  const matchesFavorite = (id?: string) =>
    !onlyFavorites || (!!id && favorites.values.has(id));
  const variants = new Map<string, ProjectOffer>();
  const byVersion = new Map<string, ProjectOffer>();
  const appearances: ThemeOffer[] = [];
  const languages: LanguageOffer[] = [];
  const available = new Set<string>();
  for (const item of data?.items ?? []) {
    available.add(favoriteId(item));
    if (item.kind === 'language') {
      languages.push(item);
      continue;
    }
    if (item.kind === 'appearance') {
      appearances.push(item);
      continue;
    }
    const source = projectTemplateSource(item);
    byVersion.set(source.key + '/' + source.sha256, item);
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
  // Choose the locale before removing installed versions. Otherwise installing
  // a template would immediately offer the same template in another language.
  const offeredProjects = category('projects')
    ? [...variants.values()].filter(
        (item) =>
          matchesFavorite(favoriteId(item)) &&
          matches(item.title + ' ' + item.locale + ' ' + item.publisher.name),
      )
    : [];
  const projects = offeredProjects.filter((item) => {
    const status = marketplaceTemplateStatus(
      templates,
      projectTemplateSource(item),
    );
    const key = projectTemplateSource(item).key;
    return (
      status === 'new' ||
      (status === 'update' &&
        !item.release &&
        !templates.some(
          (t) => t.marketplace?.key === key && t.marketplace.revision,
        ))
    );
  });
  const updates = new Map<string, Offer>();
  function checkUpdate(item: Offer, installed: Receipt[]) {
    if (
      !item.release ||
      !installed.length ||
      !installed.every((source) => newer(item, source))
    )
      return;
    const latest = installed.reduce((x, y) =>
      x.revision >= y.revision ? x : y,
    );
    updates.set(item.kind + '/' + latest.key + '/' + latest.sha256, item);
  }
  for (const item of data?.items ?? []) {
    if (!item.release) continue;
    const target = receipt(item);
    if (item.kind === 'project') {
      const known = templates.flatMap(({ marketplace: m }) =>
        m && m.key === target.key ? [{ ...m, revision: m.revision ?? 0 }] : [],
      );
      checkUpdate(item, known);
    } else if (item.kind === 'appearance') {
      const known = themes.flatMap((t) =>
        t.source?.key === target.key ? [t.source] : [],
      );
      if (!themes.some((t) => samePalette(t.original, item.preview)))
        checkUpdate(item, known);
    } else {
      const prior = languagePacks.revision(item.locale)?.current;
      if (prior && prior.sha256 === verification(item.locale)?.file?.sha256)
        checkUpdate(item, [prior]);
    }
  }
  function managed(item: Offer) {
    const key = receipt(item).key;
    if (item.kind === 'appearance')
      return themes.some(
        (t) => t.source?.key === key && (item.release || t.source.revision),
      );
    if (item.kind !== 'language') return false;
    const current = languagePacks.revision(item.locale)?.current;
    return (
      current?.key === key &&
      !!(item.release || current.revision) &&
      current.sha256 === verification(item.locale)?.file?.sha256
    );
  }
  const offeredThemes = category('appearances')
    ? appearances.filter(
        (item) =>
          matchesFavorite(favoriteId(item)) &&
          matches(item.preview.name + ' ' + item.publisher.name),
      )
    : [];
  const offeredPacks = category('languages')
    ? languages.filter(
        (item) =>
          matchesFavorite(favoriteId(item)) &&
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
    : [];
  function verified(item: LanguageOffer) {
    const checked = verification(item.locale);
    if (!checked) return;
    return (
      checked.file?.bytes === item.bytes && checked.file.sha256 === item.sha256
    );
  }
  const projectsBySource = (item: LocalTemplateSummary) =>
    item.marketplace
      ? byVersion.get(item.marketplace.key + '/' + item.marketplace.sha256)
      : undefined;
  const localProjects =
    library && category('projects')
      ? templates.filter((item) => {
          const offer = projectsBySource(item);
          return (
            matchesFavorite(templateFavorite(item)) &&
            matches(
              [item.title, offer?.publisher.name, offer?.locale].join(' '),
            )
          );
        })
      : [];
  const installedPacks = tags.map((tag) => {
    const current = languagePacks.revision(tag)?.current;
    const offer = languages.find(
      (item) =>
        item.locale === tag &&
        verified(item) &&
        (!current ||
          (current.key === receipt(item).key &&
            current.sha256 === item.sha256)),
    );
    const id = offer
      ? favoriteId(offer)
      : (() => {
          return current && current.sha256 === verification(tag)?.file?.sha256
            ? 'language/' + current.key
            : favorites.installed('language', verification(tag)?.file?.sha256);
        })();
    return { tag, offer, id };
  });
  const installedStyles = themes.map((theme) => {
    const sources = appearances.filter(
      (item) =>
        samePalette(item.preview, theme.original) &&
        (!theme.source ||
          (theme.source.key === receipt(item).key &&
            theme.source.sha256 === item.sha256)),
    );
    // Identical palettes can have more than one publisher. Never guess which
    // byline or trust badge belongs on a local card.
    const offer = sources.length === 1 ? sources[0] : undefined;
    const id = offer
      ? favoriteId(offer)
      : theme.source
        ? 'appearance/' + theme.source.key.slice(0, -4)
        : favorites.installed('appearance', JSON.stringify(theme.original));
    return { theme, offer, id };
  });
  const packs = library
    ? category('languages')
      ? installedPacks.flatMap(({ tag, offer, id }) => {
          const pack = locales[tag];
          const name = offer
            ? (offer.label ?? languageNames.of(tag) ?? pack.label)
            : pack.label;
          const preview = pack.messages['project.create'] ?? pack.label;
          return matchesFavorite(id) &&
            matches(
              [
                tag,
                pack.label,
                name,
                languageNames.of(tag),
                preview,
                offer?.publisher.name,
              ].join(' '),
            )
            ? [
                {
                  offer,
                  id,
                  tag,
                  name,
                  preview,
                  count: Object.keys(pack.messages).length,
                },
              ]
            : [];
        })
      : []
    : offeredPacks
        .filter(
          (item) =>
            !Object.hasOwn(locales, item.locale) ||
            (verified(item) === false && !managed(item)),
        )
        .map((offer) => ({
          offer,
          id: favoriteId(offer),
          tag: offer.locale,
          name: offer.label ?? languageNames.of(offer.locale) ?? offer.locale,
          preview: offer.preview,
          count: offer.count,
        }));
  packs.sort(
    (a, b) =>
      Number(b.tag.split('-')[0] === base) -
      Number(a.tag.split('-')[0] === base),
  );
  const styles = library
    ? category('appearances')
      ? installedStyles.flatMap(({ theme, offer, id }) => {
          const name = themeName(themes, theme);
          return matchesFavorite(id) &&
            matches([name, offer?.publisher.name].join(' '))
            ? [{ theme, name, offer, id, design: theme.current }]
            : [];
        })
      : []
    : offeredThemes
        .filter(
          (item) =>
            !managed(item) &&
            !themes.some((theme) => samePalette(theme.original, item.preview)),
        )
        .map((offer) => ({
          theme: undefined,
          id: favoriteId(offer),
          name: offer.preview.name,
          offer,
          design: offer.preview,
        }));
  for (const item of templates) {
    const id = templateFavorite(item);
    if (id) available.add(id);
  }
  for (const { id } of [...installedPacks, ...installedStyles])
    if (id) available.add(id);
  const missing =
    !library && onlyFavorites && (failed || flatpak || data)
      ? [...favorites.values].filter(
          ([id, title]) => !available.has(id) && matches(title),
        )
      : [];
  const checking = offeredPacks.some(
    (item) =>
      Object.hasOwn(locales, item.locale) && verified(item) === undefined,
  );
  const hasOffers =
    offeredProjects.length + offeredPacks.length + offeredThemes.length > 0;
  const empty =
    !(library ? localProjects : projects).length &&
    !packs.length &&
    !styles.length &&
    !missing.length;
  function star(id: string, title: string, offer?: Offer) {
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
        onClick={() => favorites.toggle(id, title, offer)}
      >
        <Icon name="star" />
      </button>
    );
  }
  function releaseInfo(item: Offer) {
    const info = item.release;
    const url = sourceUrl(item);
    if (!info || !url) return null;
    return (
      <div className="market-release">
        <strong>
          {t('marketplace.revision', { revision: info.revision })}
          {' · Studio ≥ '}
          {info.minimumStudio}
        </strong>
        <bdi>{info.changes}</bdi>
        <small>
          <bdi>{[info.license, info.credits].filter(Boolean).join(' · ')}</bdi>
        </small>
        <button
          type="button"
          className="button subtle"
          onClick={() =>
            void openExternalLink(url).catch(() => setLinkFailed(true))
          }
        >
          {t('marketplace.source')} · {info.sourceRevision.slice(0, 7)}
        </button>
      </div>
    );
  }
  function updateCard(kind: Offer['kind'], current?: Receipt, tag?: string) {
    if (!library || !current) return;
    const item = updates.get(kind + '/' + current.key + '/' + current.sha256);
    const backup = tag && languagePacks.revision(tag)?.previous;
    if (!current.revision && !item && !backup) return;
    return (
      <div className="market-update">
        <small>
          {t('marketplace.revision', { revision: current.revision || '—' })}
        </small>
        {item && (
          <>
            <small>
              <bdi>{t('marketplace.by', { name: item.publisher.name })}</bdi>
              {item.publisher.status !== 'community' &&
                ' · ' + t(`marketplace.${item.publisher.status}`)}
            </small>
            {releaseInfo(item)}
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => onGet(item)}
            >
              {t('marketplace.getTemplateUpdate')}
            </button>
          </>
        )}
        {backup && (
          <button
            type="button"
            className="button subtle"
            disabled={busy}
            onClick={() => onRestore(tag)}
          >
            {t('marketplace.previous')}
            {' · '}
            {backup.source.revision || '—'}
          </button>
        )}
      </div>
    );
  }
  function packCard(tag: string) {
    const saved = languagePacks.revision(tag);
    if (saved && verification(tag)?.file?.sha256 === saved.current.sha256)
      return updateCard('language', saved.current, tag);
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
        {releaseInfo(item)}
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
    if (item.kind === 'language' && Object.hasOwn(locales, item.locale))
      return <small role="status">{t('marketplace.conflict')}</small>;
    const label = t(
      item.kind === 'project'
        ? marketplaceTemplateStatus(templates, projectTemplateSource(item)) ===
          'update'
          ? 'marketplace.getTemplateUpdate'
          : 'marketplace.getProject'
        : item.kind === 'language'
          ? 'marketplace.install'
          : 'marketplace.apply',
    );
    return (
      <button
        type="button"
        className="button market-get"
        aria-label={label + ' · ' + name}
        disabled={busy}
        onClick={() => onGet(item)}
      >
        <Icon name="import" />
        {label}
      </button>
    );
  }
  function activation(name: string, active: boolean, activate: () => void) {
    const label = t(active ? 'marketplace.installed' : 'marketplace.activate');
    return (
      <button
        type="button"
        className="button market-get"
        aria-label={label + ' · ' + name}
        disabled={busy || active}
        onClick={activate}
      >
        {label}
      </button>
    );
  }
  function removal(label: string, remove: () => void) {
    return (
      <button
        type="button"
        className="icon-button market-remove"
        disabled={busy}
        aria-label={label}
        title={label}
        onClick={() => {
          remove();
          importButton.current?.focus();
        }}
      >
        <Icon name="trash" />
      </button>
    );
  }
  function footer(offer?: Offer, buttons?: ReactNode) {
    if (!library && offer) return attribution(offer);
    return (
      <footer className="market-footer">
        {offer ? attribution(offer) : <small>{t('marketplace.local')}</small>}
        <div>{buttons}</div>
      </footer>
    );
  }
  return (
    <div
      className="market-browser"
      onFocusCapture={(event) => {
        lastAction.current = event.target.closest(
          '.market-tile, .market-missing',
        )
          ? event.target
          : null;
      }}
    >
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
          {!flatpak && (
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
      <div className="market-nav">
        <div
          className="market-views"
          role="group"
          aria-label={t('marketplace.views')}
        >
          <button
            type="button"
            aria-pressed={!library}
            onClick={() => {
              if (library) {
                setLibrary(false);
                setQuery('');
              }
            }}
          >
            {t('marketplace.discover')}
          </button>
          <button
            type="button"
            className="market-library"
            aria-pressed={library}
            onClick={() => {
              if (!library) {
                setLibrary(true);
                setQuery('');
                onLocal();
              }
            }}
          >
            {t('marketplace.library')}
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
              if (file)
                onImport(
                  file,
                  (kind) => {
                    setQuery('');
                    setLibrary(true);
                    setFilter(
                      kind === 'project'
                        ? 'projects'
                        : kind === 'language'
                          ? 'languages'
                          : 'appearances',
                    );
                  },
                  languageOnly,
                );
            }}
          />
          {/* Removing a language returns dialog focus here while the write
              may still be waiting for another window's lock. */}
          <button
            ref={importButton}
            className="button subtle"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) picker.current?.click();
            }}
          >
            <Icon name="import" />
            {importLabel}
          </button>
        </div>
      </div>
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
              ref={key === filter ? activeCategory : undefined}
              aria-pressed={key === filter}
              onClick={() => setFilter(key)}
            >
              {key === 'favorites' && <Icon name="star" />}
              {t(`marketplace.${key}`)}
            </button>
          ))}
        </div>
      </div>
      {favorites.failed && <p role="alert">{t('marketplace.starFailure')}</p>}
      {linkFailed && <p role="alert">{t('marketplace.failed')}</p>}
      {templatesUnavailable && category('projects') && (
        <div className="notification error" role="alert">
          <span>{t('templates.storageError')}</span>
          <button className="button" onClick={onLocal}>
            {t('templates.retry')}
          </button>
        </div>
      )}
      {!library && (flatpak || failed) ? (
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
      ) : !library && !data ? (
        <p role="status">{t('marketplace.loading')}</p>
      ) : (
        <>
          {library && localProjects.length > 0 && (
            <LocalTemplates
              locale={locale}
              busy={busy}
              items={localProjects}
              actions={templateActions}
              preview={(item) => {
                const offer = projectsBySource(item);
                const id = templateFavorite(item);
                return (
                  <>
                    {id && star(id, item.title)}
                    {offer ? (
                      <ProjectPreview key={offer.preview.sha256} item={offer} />
                    ) : (
                      <div className="market-art" aria-hidden="true">
                        <Icon name="layers" />
                      </div>
                    )}
                  </>
                );
              }}
              footer={(item, buttons) => (
                <div>
                  {item.marketplace &&
                    updateCard('project', {
                      ...item.marketplace,
                      revision: item.marketplace.revision ?? 0,
                    })}
                  {footer(projectsBySource(item), buttons)}
                </div>
              )}
            />
          )}
          {!library && !!projects.length && (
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
            <section aria-label={t('marketplace.languages')}>
              <h2>{t('marketplace.languages')}</h2>
              <div className="market-grid market-packs">
                {packs.map(({ offer, id, tag, name, preview, count }) => (
                  <article className="market-tile" key={tag}>
                    {id && star(id, name, offer)}
                    <div className="market-sample" lang={tag}>
                      <span>{tag}</span>
                      <bdi>{preview}</bdi>
                    </div>
                    <div className="market-info">
                      <div>
                        <h3>
                          <bdi>{name}</bdi>
                        </h3>
                        <small>
                          {t('marketplace.messages', {
                            count: count.toLocaleString(locale),
                          })}
                        </small>
                      </div>
                      {!library && offer
                        ? action(offer, name)
                        : activation(name, tag === locale, () =>
                            onActivate(tag),
                          )}
                    </div>
                    <div>
                      {library && packCard(tag)}
                      {footer(
                        offer,
                        library &&
                          removal(
                            t('packs.removeName', {
                              language: locales[tag].label,
                            }),
                            () => onRemoveLanguage(tag, name),
                          ),
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
          {!!styles.length && (
            <section aria-label={t('marketplace.appearances')}>
              <h2>{t('marketplace.appearances')}</h2>
              <div className="market-grid market-packs">
                {styles.map(({ offer, id, theme, name, design }) => {
                  const colors = interfaceColors(design, dark);
                  return (
                    <article
                      className="market-tile"
                      key={
                        theme
                          ? JSON.stringify(theme.original)
                          : offer && favoriteId(offer)
                      }
                    >
                      {id && star(id, name, offer)}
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
                          <bdi>{name}</bdi>
                        </h3>
                        {theme
                          ? activation(
                              name,
                              samePalette(appearance, theme.original),
                              () => onActivateTheme(theme),
                            )
                          : offer && action(offer, name)}
                      </div>
                      <div>
                        {theme && updateCard('appearance', theme.source)}
                        {footer(
                          offer,
                          theme &&
                            removal(t('packs.remove') + ' · ' + name, () =>
                              onRemoveTheme(theme),
                            ),
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
          {empty && !(templatesUnavailable && category('projects')) && (
            <div className="market-empty">
              <p role="status">
                {t(
                  templatesLoading && category('projects')
                    ? 'templates.loadingLocal'
                    : !library && checking
                      ? 'marketplace.loading'
                      : library
                        ? 'marketplace.libraryEmpty'
                        : hasOffers
                          ? 'marketplace.discoveredAll'
                          : onlyFavorites && !favorites.values.size
                            ? 'marketplace.noFavorites'
                            : 'marketplace.empty',
                )}
              </p>
              {query.trim() && (
                <button
                  type="button"
                  className="button"
                  onClick={() => setQuery('')}
                >
                  {t('templates.clear')}
                </button>
              )}
            </div>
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
