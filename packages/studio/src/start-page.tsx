import { searchText } from './search-text';
import { InfoDisclosure } from './info-disclosure';
import { useId, useRef, useState, type DragEvent, type Ref } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import type { Project } from '@koxora/project';
import type { ProjectSummary } from '@koxora/persistence';
import { ProjectTitle } from './project-title';
import { useLibrarySelection } from './library-selection';
import type { LibraryActions, LibraryRow } from './library-batch';
import type { useProjectOrder } from './project-order';
import { treeDrop, type TreeDrop } from './tree-drop';
import './start-page.css';

const projectOrderType = 'application/x-koxora-project-order';

export interface StartPageProps {
  libraryActions: LibraryActions;
  project: Project | null;
  items: ProjectSummary[];
  order: ReturnType<typeof useProjectOrder>;
  busy: boolean;
  operation:
    'loading' | 'opening' | 'saving' | 'importing' | 'exporting' | null;
  locale: string;
  native: boolean;
  titleRef?: Ref<HTMLHeadingElement>;
  onCreate: () => void;
  onMarketplace: () => void;
  onImport: () => void;
  onRefresh: () => void;
  onOpen: (id: string) => void;
  onRecover: (id: string) => void;
  onRename: (id: string, title: string) => boolean | Promise<boolean>;
}

/** The local library uses the available workspace width independently of disclosure content. */
export function StartPage({
  libraryActions,
  project,
  items,
  order,
  busy,
  operation,
  locale,
  native,
  titleRef,
  onCreate,
  onMarketplace,
  onImport,
  onRefresh,
  onOpen,
  onRecover,
  onRename,
}: StartPageProps) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const libraryId = useId();
  const resultsId = useId();
  const countId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [drop, setDrop] = useState<TreeDrop | null>(null);
  const dragged = useRef<{ ids: string[]; moving: LibraryRow[] } | null>(null);
  const fromControl = useRef(false);

  const search = searchText(locale, query.trim());
  const projects = items.map((item) => {
    const active = project?.manifest.projectId === item.id;
    const row: LibraryRow = {
      kind: 'project',
      updatedAt: active ? project.manifest.updatedAt : item.updatedAt,
      id: item.id,
      projectId: item.id,
      title: active
        ? project.manifest.title
        : (item.title ?? t('project.unreadable')),
    };
    return { item, row, active };
  });
  // Recovery entries stay reachable, but cannot take part in a move.
  const matching = projects.filter(
    ({ item, row }) =>
      item.title === null ||
      !search ||
      searchText(locale, row.title).includes(search),
  );
  const rows = matching
    .filter(({ item }) => item.title !== null)
    .map(({ row }) => row);
  const selection = useLibrarySelection(rows, libraryActions);
  const movable = !busy && !libraryActions.locked;
  const visible = new Set(rows.map((row) => row.id));
  function destination(event: DragEvent<HTMLLIElement>, target?: LibraryRow) {
    const source = dragged.current;
    if (
      !source ||
      !target ||
      !movable ||
      !event.dataTransfer.types.includes(projectOrderType) ||
      event.dataTransfer.types.includes('Files') ||
      source.ids.length !== items.length ||
      source.ids.some((id, index) => items[index].id !== id) ||
      source.moving.some((row) => !visible.has(row.id))
    )
      return null;
    const box = event.currentTarget.getBoundingClientRect();
    // Compute the gap in the full list, including any hidden neighbors.
    return treeDrop(
      projects.map(({ row }) => row),
      source.moving,
      target,
      (event.clientY - box.top) / box.height,
    );
  }
  function finishDrag() {
    dragged.current = null;
    setDrop(null);
  }
  const clearSearch = () => {
    setQuery('');
    searchInput.current?.focus();
  };
  const dates = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <div className="studio-start">
      <header className="start-heading dashboard-heading">
        <div>
          <p className="start-local-note">
            <Icon name="shield" />
            {t('start.localNote')}
          </p>
          <h1 ref={titleRef} tabIndex={-1}>
            {t('start.library')}
          </h1>
          <p className="start-description">{t('start.libraryDescription')}</p>
        </div>
        <div className="start-actions">
          <button className="button primary" disabled={busy} onClick={onCreate}>
            <Icon name="plus" />
            {t('start.blank')}
          </button>
          <button className="button" disabled={busy} onClick={onMarketplace}>
            <Icon name="store" />
            {t('marketplace.title')}
          </button>
          <button className="button" disabled={busy} onClick={onImport}>
            <Icon name="import" />
            {t('start.openFile')}
          </button>
        </div>
      </header>
      <div className="start-content">
        <section className="start-library" aria-labelledby={libraryId}>
          <div className="start-section-heading">
            <h2 id={libraryId}>
              {t('project.recent')}
              <span className="start-count">
                {new Intl.NumberFormat(locale).format(matching.length)}
              </span>
            </h2>
            <button
              className="button subtle"
              aria-label={t('project.refresh')}
              title={t('project.refresh')}
              disabled={busy}
              onClick={onRefresh}
            >
              <Icon name="refresh" />
              {t('project.refresh')}
            </button>
          </div>
          <div className="start-search-row">
            <label>
              {t('start.search' as MessageKey)}
              <input
                ref={searchInput}
                type="search"
                autoComplete="off"
                value={query}
                aria-controls={resultsId}
                aria-describedby={countId}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {query && (
              <button className="button" onClick={clearSearch}>
                {t('start.clearSearch' as MessageKey)}
              </button>
            )}
            <p id={countId} className="start-search-count" role="status">
              {t('start.searchResults' as MessageKey, {
                count: new Intl.NumberFormat(locale).format(matching.length),
                total: new Intl.NumberFormat(locale).format(items.length),
              })}
            </p>
          </div>
          {selection.toolbar}
          {selection.dialog}
          {search && items.some((item) => item.title === null) && (
            <p className="start-search-recovery">
              {t('start.recoverySearchHelp' as MessageKey)}
            </p>
          )}
          {operation && (
            <p className="start-loading" role="status">
              <span className="spinner" />
              {t(`operation.${operation}`)}
            </p>
          )}
          {!items.length && !busy ? (
            <div className="start-empty" id={resultsId}>
              <Icon name="file" />
              <div>
                <h3>{t('dashboard.emptyTitle')}</h3>
                <p>{t('dashboard.emptyDescription')}</p>
              </div>
            </div>
          ) : !matching.length && !busy ? (
            <div className="start-empty start-search-empty" id={resultsId}>
              <p>{t('start.noMatches' as MessageKey)}</p>
            </div>
          ) : (
            <>
              <div className="start-list-columns" aria-hidden="true">
                <span>{t('project.name')}</span>
                <span>{t('start.updated')}</span>
                <span />
              </div>
              <ul className="start-project-list" id={resultsId}>
                {matching.map(({ item, row: entry, active }) => {
                  const row = item.title !== null ? entry : undefined;
                  const updated = item.updatedAt
                    ? new Date(item.updatedAt)
                    : null;
                  return (
                    <li
                      key={item.id}
                      data-batch={row && selection.chosen(row)}
                      draggable={!!row && movable}
                      data-drop={drop?.key === item.id ? drop.edge : undefined}
                      onPointerDownCapture={(event) => {
                        fromControl.current =
                          event.target instanceof Element &&
                          !!event.target.closest('button,input');
                      }}
                      onDragStart={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (!row || !movable || fromControl.current) {
                          event.preventDefault();
                          return;
                        }
                        dragged.current = {
                          ids: items.map((p) => p.id),
                          moving: selection.chosen(row)
                            ? selection.selected
                            : [row],
                        };
                        event.dataTransfer.setData(projectOrderType, 'move');
                        event.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={finishDrag}
                      onDragOver={(event) => {
                        const next = destination(event, row);
                        setDrop(next);
                        if (next) {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                        }
                      }}
                      onDragLeave={(event) => {
                        if (!(
                          event.relatedTarget instanceof Node &&
                          event.currentTarget.contains(event.relatedTarget)
                        ))
                          setDrop(null);
                      }}
                      onDrop={(event) => {
                        const source = dragged.current;
                        if (
                          !source ||
                          !event.dataTransfer.types.includes(
                            projectOrderType,
                          ) ||
                          event.dataTransfer.types.includes('Files')
                        )
                          return;
                        event.preventDefault();
                        const next = destination(event, row);
                        finishDrag();
                        if (next?.index === undefined) return;
                        order.reorder(
                          source.ids,
                          source.moving.map((r) => r.id),
                          next.index,
                        );
                        selection.clear();
                      }}
                      onClickCapture={(event) => {
                        if (
                          !row ||
                          !(event.ctrlKey || event.metaKey || event.shiftKey) ||
                          (event.target instanceof Element &&
                            event.target.closest('input'))
                        )
                          return;
                        event.preventDefault();
                        event.stopPropagation();
                        selection.toggle(row, event.shiftKey);
                      }}
                      className={`project-card start-project-row ${active ? 'active' : ''}`}
                    >
                      <div className="start-project-main">
                        {row && selection.checkbox(row)}
                        <span className="start-project-icon" aria-hidden="true">
                          <Icon name="file" />
                        </span>
                        <div className="start-project-copy">
                          <ProjectTitle
                            title={entry.title}
                            locale={locale}
                            disabled={busy || item.title === null}
                            onRename={(title) => onRename(item.id, title)}
                          />
                          <p className="card-meta">
                            {item.title !== null
                              ? t('project.structure', {
                                  documents: item.documents ?? 0,
                                  pages: item.pages ?? 0,
                                })
                              : t('project.recoveryAvailable')}
                            {active && (
                              <span className="badge">
                                {t('workspace.activeBadge')}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="start-project-date">
                        {updated && Number.isFinite(updated.getTime()) && (
                          <time dateTime={updated.toISOString()}>
                            <span className="sr-only">
                              {t('start.updated')}{' '}
                            </span>
                            {dates.format(updated)}
                          </time>
                        )}
                      </div>
                      <div className="start-row-actions">
                        <button
                          className="button open-button"
                          disabled={busy}
                          onClick={() => onOpen(item.id)}
                        >
                          {t('project.open')}
                          <Icon name="arrow" />
                        </button>
                        <button
                          className="icon-button"
                          aria-label={t('project.recover')}
                          title={t('project.recover')}
                          disabled={busy}
                          onClick={() => onRecover(item.id)}
                        >
                          <Icon name="refresh" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {!native && <p className="start-drop-note">{t('opening.drop')}</p>}
          <InfoDisclosure className="start-help" title={t('controls.help')}>
            <p>{t('project.backup')}</p>
            <p>{t('workspace.note')}</p>
          </InfoDisclosure>
        </section>
      </div>
    </div>
  );
}
