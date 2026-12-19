import {
  elementSearchLimit,
  searchElements,
  type ElementFilter,
} from './element-search';
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  externalIconNames,
  shapeRegistry,
  isShapeKind,
  isDrawing,
} from '@koxora/editor-core';
import type { DiagramTool } from './diagram-tools';
import { PALETTE_KEYS } from './shortcuts';
import './shape-palette.css';

import {
  libraryCategories,
  readLibraryPreferences,
  enabledLibraries,
  type LibraryPreferences,
  writeLibrarySelection,
} from './library-preferences';
import { symbolName } from './external-symbols';
import {
  BrowseElements,
  ShapeCategories,
  IconProviders,
  ExternalOptions,
} from './shape-categories';
import { ShapePaintGlyph } from './shape-paint-glyph';

let sessionSelection: LibraryPreferences | null = null;
let sessionRemember = true;

const toolKey = (item: DiagramTool) =>
  (isShapeKind(item) || item === 'freehand'
    ? `shape.${item}`
    : `diagram.${item}`) as MessageKey;
const tabs = ['shapes', 'drawing', 'connections'] as const;
type PaletteMode = (typeof tabs)[number];
export interface ShapePaletteHandle {
  browse: (mode: 'shapes' | 'connections') => void;
}

/** Categories filter the shared registry; imported kind strings never load assets or code. */
export function ShapePalette({
  ref,
  focusCanvas,
  locale,
  tool,
  activate,
  writable,
  repeat,
  setRepeat,
  inkControls,
  drawingTools,
  connectionTools,
  connectionActive = false,
}: {
  ref: Ref<ShapePaletteHandle>;
  focusCanvas: () => void;
  locale: string;
  tool: DiagramTool;
  activate: (tool: DiagramTool) => void;
  writable: boolean;
  repeat: boolean;
  setRepeat: (value: boolean) => void;
  inkControls?: ReactNode;
  drawingTools?: ReactNode;
  connectionTools?: (
    query: string,
    actionsContainer: HTMLDivElement | null,
  ) => ReactNode;
  connectionActive?: boolean;
}) {
  const [preferences, setPreferences] = useState<LibraryPreferences>(
    () =>
      sessionSelection ??
      readLibraryPreferences({
        getItem: (key) => localStorage.getItem(key),
      }),
  );
  const { categories, providers } = preferences;
  const enabled = useMemo(() => enabledLibraries(providers), [providers]);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [remember, setRemember] = useState(sessionRemember);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [browser, setBrowser] = useState<'ribbon' | 'catalog' | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [connectionQuery, setConnectionQuery] = useState('');
  const [mode, setMode] = useState<PaletteMode>(
    connectionActive ? 'connections' : 'shapes',
  );
  const [seenTool, setSeenTool] = useState(tool);
  if (tool !== seenTool) {
    setSeenTool(tool);
    if (connectionActive) setMode('connections');
    else if (isShapeKind(tool) || (tool === 'freehand' && mode !== 'drawing'))
      setMode('shapes');
  }
  const changeTab = useCallback(
    (next: PaletteMode) => {
      if (
        mode !== next &&
        ((mode === 'drawing' && tool === 'freehand') ||
          (next === 'drawing' && tool !== 'freehand' && tool !== 'select'))
      )
        activate('select');
      setMode(next);
    },
    [mode, tool, activate],
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [connectionActions, setConnectionActions] =
    useState<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState(false);
  const [inlineFilters, setInlineFilters] = useState(false);
  const ribbonId = useId();
  const ribbon = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  useImperativeHandle(
    ref,
    () => ({
      browse: (next) => {
        if (!writable) return;
        if (next === 'shapes') setBrowser('catalog');
        else {
          changeTab('connections');
          setConnectionQuery('');
          requestAnimationFrame(() => searchInput.current?.focus());
        }
      },
    }),
    [writable, changeTab],
  );
  const [quickCategory, setQuickCategory] = useState<ElementFilter>('all');
  const [pageAnchor, setPageAnchor] = useState(0);
  const [capacity, setCapacity] = useState(16);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = strip.current!;
    const root = ribbon.current!;
    const measure = () => {
      const toolbar = element.querySelector<HTMLElement>('.shape-palette')!;
      const button = toolbar.querySelector<HTMLElement>('.palette-tool');
      const width = button?.getBoundingClientRect().width ?? 27;
      const padding = getComputedStyle(toolbar);
      const gap = Number.parseFloat(padding.columnGap) || 1;
      const available =
        toolbar.clientWidth -
        Number.parseFloat(padding.paddingLeft) -
        Number.parseFloat(padding.paddingRight);
      if (available > 0 && width > 0) {
        setMeasured(true);
        setCapacity(Math.max(1, Math.floor((available + gap) / (width + gap))));
      }
      const scale =
        Number.parseFloat(
          getComputedStyle(root).getPropertyValue('--ui-scale'),
        ) || 1;
      setInlineFilters(root.clientWidth >= 860 * scale);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const t = (key: string) => translate(locale, key as MessageKey);
  const matches = useMemo(
    () => searchElements(locale, query, quickCategory, enabled, categories),
    [locale, query, quickCategory, enabled, categories],
  );
  const toolName = (item: DiagramTool) =>
    externalIconNames.has(item) ? symbolName(locale, item) : t(toolKey(item));
  // Reserve a current-tool slot so arming a shape cannot shift page boundaries.
  const pinTool =
    tool !== 'select' &&
    tool !== 'pan' &&
    !isDrawing(tool) &&
    tool !== 'junction';
  const reservePen = matches.includes('freehand') ? 1 : 0;
  const pageSize = Math.max(
    1,
    Math.min(matches.length || 1, capacity - 3 - reservePen),
  );
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  // An exact catalog position survives repeated width changes without drift.
  const currentPage = Math.min(
    Math.floor(pageAnchor / pageSize),
    pageCount - 1,
  );
  const setPage = (next: number) => setPageAnchor(next * pageSize);
  const wheelPages = useRef({
    page: currentPage,
    count: pageCount,
    size: pageSize,
  });
  const wheelMotion = useRef({
    amount: 0,
    direction: 0,
    lastEvent: 0,
    nextPage: 0,
  });
  useLayoutEffect(() => {
    wheelPages.current = {
      page: currentPage,
      count: pageCount,
      size: pageSize,
    };
  }, [currentPage, pageCount, pageSize]);
  useEffect(() => {
    wheelMotion.current = {
      amount: 0,
      direction: 0,
      lastEvent: 0,
      nextPage: 0,
    };
  }, [quickCategory, query, pageSize, pageCount]);
  useEffect(() => {
    const element = strip.current!;
    const wheel = (event: WheelEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        wheelPages.current.count < 2 ||
        (event.target instanceof Element &&
          event.target.closest(
            'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="listbox"]',
          ))
      )
        return;
      const axis =
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : event.deltaY;
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? Math.max(1, element.clientWidth)
            : 1;
      const delta = axis * unit;
      if (!Number.isFinite(delta) || delta === 0) return;
      // A nonpassive native listener is required to contain scrolling here.
      // At either end, keep the strip still rather than moving the workbench.
      event.preventDefault();
      event.stopPropagation();
      const now = performance.now();
      const motion = wheelMotion.current;
      const direction = Math.sign(delta);
      if (direction !== motion.direction || now - motion.lastEvent > 160)
        motion.amount = 0;
      motion.direction = direction;
      motion.lastEvent = now;
      if (now < motion.nextPage) return;
      motion.amount += delta;
      // Accumulate small trackpad deltas; a mouse notch advances one page.
      if (Math.abs(motion.amount) < 48) return;
      motion.amount = 0;
      motion.nextPage = now + 240;
      const current = wheelPages.current;
      const next = Math.max(
        0,
        Math.min(current.count - 1, current.page + direction),
      );
      if (next === current.page) return;
      current.page = next;
      setPageAnchor(next * current.size);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);
  const pageStart = currentPage * pageSize;
  const tools: DiagramTool[] = [
    'select',
    'pan',
    ...matches.slice(pageStart, pageStart + pageSize),
  ];
  // Menu/shortcut activation can select a tool outside the current category.
  // Keep that explicit choice visible and retain a keyboard entry point.
  if (pinTool && !tools.includes(tool)) tools.splice(2, 0, tool);
  // Preserve the pen's established quick/End-key entry point when enabled.
  if (matches.includes('freehand') && !tools.includes('freehand'))
    tools.push('freehand');
  const focusTool =
    tools.includes(tool) && (writable || tool === 'select' || tool === 'pan')
      ? tool
      : 'select';
  const updateFilters = (
    next: LibraryPreferences,
    nextQuery: string,
    nextFilter: ElementFilter = quickCategory,
  ) => {
    const libraries = enabledLibraries(next.providers);
    const filter =
      libraries.find((id) => id === nextFilter) ??
      next.categories.find((id) => id === nextFilter) ??
      'all';
    setQuickCategory(filter);
    setPreferences(next);
    setQuery(nextQuery);
    setPage(0);
    // A filtered-out insertion tool must never remain armed invisibly.
    if (
      tool !== 'select' &&
      tool !== 'pan' &&
      (mode === 'shapes' || externalIconNames.has(tool)) &&
      !connectionActive &&
      !searchElements(
        locale,
        nextQuery,
        filter,
        libraries,
        next.categories,
      ).includes(tool)
    )
      activate('select');
  };
  function applyPreferences(next: LibraryPreferences, keep: boolean) {
    sessionSelection = next;
    sessionRemember = keep;
    setRemember(keep);
    updateFilters(next, query);
    setStorageFailed(
      !writeLibrarySelection(
        {
          setItem: (key, value) => localStorage.setItem(key, value),
          removeItem: (key) => localStorage.removeItem(key),
        },
        next.categories,
        keep,
        next.providers,
      ),
    );
  }
  const icons = {
    freehand: 'M 3 25 Q 7 5 13 16 T 29 6',
    select: 'M 7 4 L 25 18 L 17 19 L 13 27 Z',
    pan: 'M 16 3 V 29 M 3 16 H 29 M 11 8 L 16 3 L 21 8 M 11 24 L 16 29 L 21 24 M 8 11 L 3 16 L 8 21 M 24 11 L 29 16 L 24 21',
  };
  return (
    <div
      className="element-library compact-tool-ribbon"
      ref={ribbon}
      data-ribbon-mode={mode}
      data-palette-measured={measured}
      data-palette-capacity={capacity}
      data-palette-page-size={pageSize}
    >
      <div className="ribbon-header">
        {connectionTools && (
          <div
            className="ribbon-mode-tabs"
            role="tablist"
            aria-label={t('ribbon.heading')}
            onKeyDown={(event) => {
              if (
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
              )
                return;
              event.preventDefault();
              const index = tabs.indexOf(mode);
              const next =
                event.key === 'Home'
                  ? tabs[0]
                  : event.key === 'End'
                    ? tabs[2]
                    : tabs[
                        (index +
                          (event.key === 'ArrowRight' ? 1 : -1) +
                          tabs.length) %
                          tabs.length
                      ];
              changeTab(next);
              requestAnimationFrame(() =>
                ribbon.current
                  ?.querySelector<HTMLButtonElement>(
                    `[data-ribbon-tab="${next}"]`,
                  )
                  ?.focus(),
              );
            }}
          >
            {tabs.map((value) => (
              <button
                type="button"
                role="tab"
                key={value}
                data-ribbon-tab={value}
                id={`${ribbonId}-${value}-tab`}
                aria-controls={`${ribbonId}-${value}-panel`}
                aria-selected={mode === value}
                tabIndex={mode === value ? 0 : -1}
                onClick={() => {
                  changeTab(value);
                }}
              >
                {t(`ribbon.${value}`)}
              </button>
            ))}
          </div>
        )}
        <label className="ribbon-repeat" hidden={mode === 'drawing'}>
          <input
            type="checkbox"
            checked={repeat}
            onChange={(event) => setRepeat(event.target.checked)}
          />
          {t('editing.repeat')}
        </label>
        <label className="ribbon-search" hidden={mode === 'drawing'}>
          <span className="sr-only">{t('palette.search')}</span>
          <input
            ref={searchInput}
            type="search"
            maxLength={mode === 'shapes' ? elementSearchLimit : undefined}
            value={mode === 'shapes' ? query : connectionQuery}
            placeholder={t('palette.search')}
            onChange={(event) => {
              if (mode === 'connections')
                setConnectionQuery(event.target.value);
              else updateFilters(preferences, event.target.value);
            }}
          />
        </label>
        <div
          ref={setConnectionActions}
          className="ribbon-connection-actions"
          hidden={mode !== 'connections'}
        />
        {mode === 'shapes' && connectionActive && (
          <span className="ribbon-active-label" role="status">
            {translate(locale, 'ribbon.activeTool' as MessageKey, {
              tool: toolName(tool),
            })}
          </span>
        )}
        <button
          type="button"
          className="button compact ribbon-filter-toggle"
          hidden={inlineFilters || mode !== 'shapes'}
          aria-label={t('ribbon.libraries')}
          title={t('ribbon.libraries')}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((value) => !value)}
        >
          {'☷'}
        </button>
        <div
          className="element-filters ribbon-shape-filters"
          hidden={mode !== 'shapes' || (!inlineFilters && !filtersOpen)}
          role="group"
          aria-label={t('palette.filters')}
        >
          <button
            className="button compact category-picker-button"
            type="button"
            aria-label={t('palette.chooseCategories')}
            onClick={() => setCategoriesOpen(true)}
          >
            {t('palette.chooseCategories')}
            <span className="category-picker-count" aria-hidden="true">
              {categories.length}/{libraryCategories.length}
            </span>
          </button>
          <button
            className="button compact"
            type="button"
            onClick={() => setBrowser('ribbon')}
          >
            {t('palette.browseElements')}
          </button>
          <label className="quick-library-filter">
            {t('palette.quickCategory')}
            <select
              value={quickCategory}
              onChange={(event) =>
                updateFilters(
                  preferences,
                  query,
                  event.currentTarget.value as ElementFilter,
                )
              }
            >
              <option value="all">
                {t(
                  query.trim() ? 'palette.allLibraries' : 'palette.allEnabled',
                )}
              </option>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {t(`palette.category.${category}`)}
                </option>
              ))}
              <ExternalOptions locale={locale} enabled={enabled} />
            </select>
          </label>
          <span className="element-results" role="status">
            {translate(locale, 'palette.results' as MessageKey, {
              count: matches.length,
            })}
          </span>
        </div>
      </div>
      <div
        role={connectionTools ? 'tabpanel' : undefined}
        id={`${ribbonId}-shapes-panel`}
        aria-labelledby={connectionTools ? `${ribbonId}-shapes-tab` : undefined}
        hidden={mode !== 'shapes'}
      >
        <div
          className="palette-strip"
          ref={strip}
          title={t('palette.wheelHelp')}
        >
          <button
            type="button"
            className="button palette-page-button"
            aria-label={t('palette.previousPage')}
            title={t('palette.previousPage')}
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            {'‹'}
          </button>
          <div
            className="shape-palette"
            role="toolbar"
            aria-label={translate(locale, 'diagram.tools')}
            onKeyDown={(event) => {
              if (!PALETTE_KEYS.includes(event.key)) return;
              event.preventDefault();
              const buttons = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  'button:not(:disabled)',
                ),
              ];
              const index = buttons.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? buttons.length - 1
                    : (index +
                        (['ArrowLeft', 'ArrowUp'].includes(event.key)
                          ? -1
                          : 1) +
                        buttons.length) %
                      buttons.length;
              buttons[next]?.focus();
              buttons[next]?.scrollIntoView({
                block: 'nearest',
                inline: 'nearest',
              });
            }}
          >
            {tools.map((item) => {
              const name = toolName(item);
              const definition = isShapeKind(item)
                ? shapeRegistry[item]
                : undefined;
              const path = isShapeKind(item)
                ? isDrawing(item)
                  ? 'M 3 16 H 29'
                  : item === 'text'
                    ? 'M 6 6 H 26 M 16 6 V 27 M 11 27 H 21'
                    : shapeRegistry[item].path(26, 22, 5)
                : icons[item];
              return (
                <button
                  key={item}
                  className="palette-tool"
                  data-library-kind={
                    isShapeKind(item) || item === 'freehand' ? item : undefined
                  }
                  title={`${name} — ${translate(locale, item === 'freehand' ? 'freehand.help' : isDrawing(item) ? 'diagram.linkHelp' : item === 'select' ? 'diagram.selectHelp' : item === 'pan' ? 'diagram.panHelp' : 'diagram.toolHelp')}`}
                  aria-label={name}
                  aria-pressed={tool === item}
                  tabIndex={focusTool === item ? 0 : -1}
                  disabled={
                    !writable && (isShapeKind(item) || item === 'freehand')
                  }
                  onClick={() => activate(item)}
                >
                  {definition?.paint ? (
                    <ShapePaintGlyph definition={definition} />
                  ) : (
                    <svg viewBox="0 0 32 32" aria-hidden="true">
                      <path
                        d={path}
                        transform={
                          isShapeKind(item) &&
                          !isDrawing(item) &&
                          item !== 'text'
                            ? 'translate(3 5)'
                            : undefined
                        }
                      />
                      {item === 'arrow' && (
                        <path d={'M 22 10 L 29 16 L 22 22'} />
                      )}
                    </svg>
                  )}
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="button palette-page-button"
            aria-label={t('palette.nextPage')}
            title={t('palette.nextPage')}
            disabled={currentPage + 1 >= pageCount}
            onClick={() => setPage(currentPage + 1)}
          >
            {'›'}
          </button>
        </div>
        <p className="palette-page-status" role="status">
          {translate(locale, 'palette.pageStatus' as MessageKey, {
            start: matches.length ? pageStart + 1 : 0,
            end: Math.min(pageStart + pageSize, matches.length),
            count: matches.length,
          })}
        </p>
      </div>
      {drawingTools && (
        <div
          role="tabpanel"
          id={`${ribbonId}-drawing-panel`}
          aria-labelledby={`${ribbonId}-drawing-tab`}
          hidden={mode !== 'drawing'}
        >
          {mode === 'drawing' && drawingTools}
        </div>
      )}
      {(mode === 'drawing' || (mode === 'shapes' && tool === 'freehand')) &&
        inkControls}
      {connectionTools && (
        <div
          role="tabpanel"
          id={`${ribbonId}-connections-panel`}
          aria-labelledby={`${ribbonId}-connections-tab`}
          hidden={mode !== 'connections'}
        >
          {connectionTools(connectionQuery, connectionActions)}
        </div>
      )}
      {mode === 'shapes' && !matches.length && (
        <p className="element-empty">
          {t(
            categories.length || query.trim()
              ? 'palette.empty'
              : 'palette.noCategories',
          )}
        </p>
      )}
      {storageFailed && (
        <p className="element-empty" role="status">
          {t('palette.rememberFailed')}
        </p>
      )}
      {browser && (
        <BrowseElements
          locale={locale}
          enabled={enabled}
          onProviders={() => setProvidersOpen(true)}
          initialQuery={browser === 'catalog' ? '' : query}
          initialFilter={browser === 'catalog' ? 'all' : quickCategory}
          fromInsert={browser === 'catalog'}
          active={tool}
          writable={writable}
          onCancel={() => setBrowser(null)}
          onChoose={(kind) => {
            const index = matches.indexOf(kind);
            if (index >= 0) setPage(Math.floor(index / pageSize));
            activate(kind);
            setBrowser(null);
            if (browser === 'catalog') {
              setMode('shapes');
              requestAnimationFrame(focusCanvas);
            }
          }}
        />
      )}
      {categoriesOpen && (
        <ShapeCategories
          locale={locale}
          onProviders={() => setProvidersOpen(true)}
          selected={categories}
          remember={remember}
          onCancel={() => setCategoriesOpen(false)}
          onApply={(selected, keep) =>
            applyPreferences({ categories: selected, providers }, keep)
          }
        />
      )}
      {providersOpen && (
        <IconProviders
          locale={locale}
          selected={providers}
          onChange={(selected) =>
            applyPreferences({ categories, providers: selected }, remember)
          }
          onCancel={() => setProvidersOpen(false)}
        />
      )}
    </div>
  );
}
