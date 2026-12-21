import {
  elementSearchLimit,
  searchElements,
  type ElementFilter,
} from './element-search';
import { useMemo, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  externalLibrary,
  type ExternalLibrary,
  shapeKinds,
  shapeRegistry,
  isDrawing,
} from '@koxora/editor-core';
import { libraryName, symbolName } from './external-symbols';
import { Dialog } from '@koxora/ui';
import { ShapePaintGlyph } from './shape-paint-glyph';
import {
  iconProviders,
  enabledLibraries,
  type IconProvider,
  libraryCategories,
  libraryElementKinds,
  type LibraryCategory,
  type LibraryElement,
} from './library-preferences';

export function ExternalOptions({
  locale,
  enabled,
}: {
  locale: string;
  enabled: readonly ExternalLibrary[];
}) {
  if (!enabled.length) return null;
  return (
    <optgroup label={translate(locale, 'palette.externalLibraries')}>
      {enabled.map((id) => (
        <option key={id} value={id}>
          {libraryName(locale, id)}
        </option>
      ))}
    </optgroup>
  );
}

export function IconProviders({
  locale,
  selected,
  onChange,
  onCancel,
}: {
  locale: string;
  selected: readonly IconProvider[];
  onChange: (providers: IconProvider[]) => void;
  onCancel: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  return (
    <Dialog
      className="shape-categories-dialog icon-provider-dialog"
      title={t('palette.externalLibraries')}
      onCancel={onCancel}
    >
      <p className="category-selection-description">
        {t('palette.externalDescription')}
      </p>
      <div className="category-selection-actions">
        <button
          type="button"
          className="button"
          onClick={() => onChange([...iconProviders])}
        >
          {t('palette.selectAllCategories')}
        </button>
        <button type="button" className="button" onClick={() => onChange([])}>
          {t('palette.clearCategories')}
        </button>
      </div>
      <div className="category-selection-list icon-provider-list">
        {iconProviders.map((id) => {
          const count = enabledLibraries([id]).reduce(
            (total, library) => total + externalLibrary[library].length,
            0,
          );
          return (
            <label key={id}>
              <input
                type="checkbox"
                checked={selected.includes(id)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  onChange(
                    iconProviders.filter((item) =>
                      item === id ? checked : selected.includes(item),
                    ),
                  );
                }}
              />
              <span>
                {id === 'iconoir' ? 'Iconoir' : libraryName(locale, id)}
              </span>
              <span className="category-picker-count" aria-hidden="true">
                {count.toLocaleString(locale)}
              </span>
            </label>
          );
        })}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onCancel}>
          {t('office.close')}
        </button>
      </div>
    </Dialog>
  );
}

function ElementGlyph({ kind }: { kind: LibraryElement }) {
  const definition = shapeRegistry[kind];
  if (definition.paint) return <ShapePaintGlyph definition={definition} />;
  const path = isDrawing(kind)
    ? 'M 3 16 H 29'
    : kind === 'text'
      ? 'M 6 6 H 26 M 16 6 V 27 M 11 27 H 21'
      : shapeRegistry[kind].path(26, 22, 5);
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path
        d={path}
        transform={
          !isDrawing(kind) && kind !== 'text' ? 'translate(3 5)' : undefined
        }
      />
      {kind === 'arrow' && <path d={'M 22 10 L 29 16 L 22 22'} />}
    </svg>
  );
}

/** A bounded labelled grid scales independently of the compact quick toolbar. */
export function BrowseElements({
  locale,
  enabled,
  onProviders,
  initialQuery,
  initialFilter = 'all',
  active,
  writable,
  fromInsert = false,
  onCancel,
  onChoose,
}: {
  locale: string;
  enabled: readonly ExternalLibrary[];
  onProviders: () => void;
  initialQuery: string;
  initialFilter?: ElementFilter;
  active: string;
  writable: boolean;
  fromInsert?: boolean;
  onCancel: () => void;
  onChoose: (kind: LibraryElement) => void;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialFilter);
  const [limit, setLimit] = useState(48);
  if (
    category !== 'all' &&
    !libraryCategories.some((id) => id === category) &&
    !enabled.some((id) => id === category)
  ) {
    setCategory('all');
  }
  const grid = useRef<HTMLUListElement>(null);
  const resultsScroll = useRef<HTMLDivElement>(null);
  const matches = useMemo(
    () => searchElements(locale, query, category, enabled),
    [locale, query, category, enabled],
  );
  function resetResults() {
    setLimit(48);
    if (resultsScroll.current) resultsScroll.current.scrollTop = 0;
  }
  const results = (
    <>
      {!matches.length && <p>{t('palette.fullCatalogEmpty')}</p>}
      <ul className="element-browser-grid" ref={grid}>
        {matches.slice(0, limit).map((kind) => (
          <li key={kind}>
            <button
              type="button"
              data-library-kind={kind}
              aria-pressed={active === kind}
              disabled={!writable}
              onClick={() => onChoose(kind)}
            >
              <ElementGlyph kind={kind} />
              <span>{symbolName(locale, kind)}</span>
            </button>
          </li>
        ))}
      </ul>
      {limit < matches.length && (
        <button
          className="button element-browser-more"
          type="button"
          onClick={() => {
            const next = matches[limit];
            setLimit((current) => current + 48);
            requestAnimationFrame(() =>
              grid.current
                ?.querySelector<HTMLButtonElement>(
                  `[data-library-kind="${next}"]`,
                )
                ?.focus(),
            );
          }}
        >
          {t('palette.showMoreElements', { count: matches.length - limit })}
        </button>
      )}
    </>
  );
  return (
    <Dialog
      className="element-browser-dialog"
      title={t(fromInsert ? 'palette.fullCatalogTitle' : 'palette.browseTitle')}
      onCancel={onCancel}
    >
      <div className="element-browser-filters">
        <label className="element-browser-search">
          {t('palette.search')}
          <input
            type="search"
            maxLength={elementSearchLimit}
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              resetResults();
            }}
          />
        </label>
        <label className="element-browser-search">
          {t(fromInsert ? 'palette.fullCatalogLibrary' : 'palette.category')}
          <select
            value={category}
            onChange={(event) => {
              setCategory(event.currentTarget.value as ElementFilter);
              resetResults();
            }}
          >
            <option value="all">
              {t(fromInsert ? 'palette.allLibraries' : 'palette.category.all')}
            </option>
            {libraryCategories.map((id) => (
              <option value={id} key={id}>
                {t(`palette.category.${id}`)}
              </option>
            ))}
            <ExternalOptions locale={locale} enabled={enabled} />
          </select>
        </label>
      </div>
      <p role="status" className="category-selection-description">
        {t('palette.results', { count: matches.length })}
      </p>
      <div className="element-browser-results" ref={resultsScroll}>
        {results}
      </div>
      <div className="dialog-actions">
        <button
          className="button"
          type="button"
          onClick={() => {
            resetResults();
            onProviders();
          }}
        >
          {t('palette.externalLibraries')}
        </button>
        <button className="button" type="button" onClick={onCancel}>
          {t('office.close')}
        </button>
      </div>
    </Dialog>
  );
}

export function ShapeCategories({
  locale,
  selected,
  remember,
  onProviders,
  onCancel,
  onApply,
}: {
  locale: string;
  selected: readonly LibraryCategory[];
  remember: boolean;
  onProviders: () => void;
  onCancel: () => void;
  onApply: (categories: LibraryCategory[], remember: boolean) => void;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const [preview, setPreview] = useState<LibraryCategory>(
    selected[0] ?? 'basic',
  );
  const tools = shapeKinds.filter((kind) =>
    libraryElementKinds[preview].includes(kind),
  );
  return (
    <Dialog
      className="shape-categories-dialog"
      title={t('palette.categoriesTitle')}
      onCancel={onCancel}
    >
      <div className="category-scroll">
        <p className="category-selection-description">
          {t('palette.categoryDescription')}
        </p>
        <div className="category-selection-actions">
          <button
            className="button"
            type="button"
            onClick={() => onApply([...libraryCategories], remember)}
          >
            {t('palette.selectAllCategories')}
          </button>
          <button
            className="button"
            type="button"
            onClick={() => onApply([], remember)}
          >
            {t('palette.clearCategories')}
          </button>
          <button className="button" type="button" onClick={onProviders}>
            {t('palette.externalLibraries')}
          </button>
        </div>
        <div className="category-selection-content">
          <div
            className="category-selection-list"
            role="group"
            aria-label={t('palette.availableCategories')}
          >
            {libraryCategories.map((category) => (
              <label
                key={category}
                className={preview === category ? 'previewed' : ''}
                onMouseEnter={() => setPreview(category)}
                onFocusCapture={() => setPreview(category)}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(category)}
                  onChange={(event) => {
                    setPreview(category);
                    const checked = event.target.checked;
                    onApply(
                      checked
                        ? libraryCategories.filter(
                            (item) =>
                              item === category || selected.includes(item),
                          )
                        : selected.filter((item) => item !== category),
                      remember,
                    );
                  }}
                />
                <span>{t(`palette.category.${category}`)}</span>
              </label>
            ))}
          </div>
          <section
            className="category-selection-preview"
            aria-label={t('palette.categoryPreview')}
          >
            <h3>{t(`palette.category.${preview}`)}</h3>
            {tools.length > 48 && (
              <p className="category-selection-description">
                {t('palette.categoryPreviewCount', {
                  count: tools.length,
                  shown: 48,
                })}
              </p>
            )}
            <ul className="category-preview-grid">
              {tools.slice(0, 48).map((kind) => {
                const name = t(`shape.${kind}` as MessageKey);
                return (
                  <li key={kind} title={name}>
                    <ElementGlyph kind={kind} />
                    <span>{name}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
        <div className="category-selection-footer">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => onApply([...selected], event.target.checked)}
            />
            {t('palette.rememberCategories')}
          </label>
          <p role="status">
            {t('palette.selectedCategories', { count: selected.length })}
          </p>
        </div>
      </div>
      <div className="dialog-actions">
        <button className="button" type="button" onClick={onCancel}>
          {t('office.close')}
        </button>
      </div>
    </Dialog>
  );
}
