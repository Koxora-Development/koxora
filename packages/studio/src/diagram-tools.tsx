import {
  transformActions,
  transformedGeometry,
  normalizedRotation,
  groupEdit,
} from '@koxora/editor-core';
import { useEffect, useId, useState, type Ref } from 'react';
import {
  DATA_CHART_KIND,
  type Page,
  type Style,
  type Project,
} from '@koxora/project';
import { LinkFields } from './element-links';
import { FillField } from './fill-field';
import { PropertySurface } from './property-surface';
import { TextRegionsEditor } from './text-regions-editor';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  elementLink,
  elementDisplayText,
  defaultTextRegions,
  type TextRegions,
  type TextRegionTarget,
  type LinkTarget,
  validLinkTarget,
  isDrawing,
  isShapeKind,
  shapeRegistry,
  supportsDeviceStyle,
  LINE_KEY,
  jsonObject,
  layerStates,
  readRichText,
  fromPlainText,
  resolveAppearance,
  readConnection,
  type Point,
  CONNECTION_KEY,
  type ShapeKind,
  type EditCommand,
  type ConnectionOptions,
  DEFAULT_CONNECTION,
  type Anchor,
  type Appearance,
  type Geometry,
  type SceneNode,
  connectionPortsForNode,
} from '@koxora/editor-core';
import { InkBar } from './ink-bar';
import { DrawingTools } from './drawing-tools';
import {
  isEraser,
  type InkTool,
  type InkOptions,
  type PointControls,
} from './drawing';
import { ShapePalette, type ShapePaletteHandle } from './shape-palette';
import { ConnectionPalette, ConnectionStyleFields } from './connection-palette';
import {
  connectionPresets as linePresets,
  connectionPresetMatches,
  applyConnectionPreset,
} from './connection-presets';
import { RichTextEditor, type TextFocusRequest } from './rich-text-editor';
import { LabelPositionField } from './label-position-field';
import { PORT_ANCHORS } from './connection-ports';
import { ToolOptions } from './tool-options';
import { parsePortAnchor, portAnchorId, portAnchorLabel } from './port-anchor';
export type DiagramTool = 'select' | 'pan' | 'freehand' | ShapeKind;
const deviceStyles = ['color', 'outline'] as const;
interface Props {
  paletteRef: Ref<ShapePaletteHandle>;
  focusCanvas: () => void;
  inkTool: InkTool;
  inkOptions: InkOptions;
  pointControls?: PointControls;
  ink: { stroke: string; strokeWidth: number };
  setInk: (ink: { stroke: string; strokeWidth: number }) => void;
  page: Page;
  portNodes: readonly SceneNode[];
  repeat: boolean;
  setRepeat: (value: boolean) => void;
  locale: string;
  tool: DiagramTool;
  source: string | null;
  candidates: string[];
  layerId: string;
  setLayer: (id: string) => void;
  activate: (tool: DiagramTool, drawing?: InkTool) => void;
  link: (id: string | null, anchor?: Anchor) => void;
  options: ConnectionOptions;
  setOptions: (options: ConnectionOptions) => void;
}

export function DiagramTools({
  paletteRef,
  focusCanvas,
  ink,
  inkTool,
  inkOptions,
  pointControls,
  setInk,
  page,
  portNodes,
  repeat,
  setRepeat,
  locale,
  tool,
  source,
  candidates,
  layerId,
  setLayer,
  activate,
  link,
  options,
  setOptions,
}: Props) {
  const t = (key: MessageKey) => translate(locale, key);
  const [target, setTarget] = useState('');
  const [anchor, setAnchor] = useState<Anchor>('auto');
  const layers = layerStates(page.layers);
  const available = page.layers.filter((l) => layers.get(l.id)?.editable);
  const multipleLayers = page.layers.length > 1;
  const connectionActive = isDrawing(tool) || tool === 'junction';
  const connectionOptions = (
    <ToolOptions locale={locale}>
      {multipleLayers && (
        <label>
          {t('diagram.layer')}
          <select value={layerId} onChange={(e) => setLayer(e.target.value)}>
            {available.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="line-preset-picker">
        {t('line.presets')}
        <select
          value={
            linePresets.find((preset) =>
              connectionPresetMatches(options, preset),
            )?.id ?? ''
          }
          onChange={(event) => {
            const preset = linePresets.find(
              (item) => item.id === event.currentTarget.value,
            );
            if (preset) setOptions(applyConnectionPreset(options, preset));
          }}
        >
          <option value="" disabled>
            {t('line.custom')}
          </option>
          {linePresets.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {t(`line.${preset.id}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      <ConnectionStyleFields
        locale={locale}
        options={options}
        onChange={setOptions}
      />
      <RoutingSelect
        locale={locale}
        value={options.routing}
        onChange={(routing) => setOptions({ ...options, routing })}
      />
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={options.startArrow === true}
          onChange={(event) =>
            setOptions({
              ...options,
              startArrow: event.target.checked,
              ...(options.sourceMarker !== undefined
                ? {
                    sourceMarker: event.target.checked ? 'arrow' : 'none',
                  }
                : {}),
            })
          }
        />
        {t('editing.startArrow')}
      </label>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={options.arrow}
          onChange={(event) =>
            setOptions({
              ...options,
              arrow: event.target.checked,
              ...(options.targetMarker !== undefined
                ? {
                    targetMarker: event.target.checked ? 'arrow' : 'none',
                  }
                : {}),
            })
          }
        />
        {t('editing.endArrow')}
      </label>
      <details className="tool-picker">
        <summary>{t('diagram.linkByName')}</summary>
        <div className="tool-picker-content">
          <select
            aria-label={t(source ? 'ports.targetShape' : 'ports.sourceShape')}
            value={candidates.includes(target) ? target : ''}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">{t('diagram.choose')}</option>
            {page.nodes
              .filter((n) => candidates.includes(n.id))
              .map((n, i) => (
                <option key={n.id} value={n.id}>
                  {translate(locale, 'diagram.nodeName', {
                    index: i + 1,
                    text: elementDisplayText(n).slice(0, 80) || n.kind,
                  })}
                </option>
              ))}
          </select>
          <AnchorSelect
            locale={locale}
            label="ports.point"
            node={portNodes.find((node) => node.id === target)}
            value={anchor}
            onChange={setAnchor}
          />
          <button
            className="button compact"
            disabled={!candidates.includes(target)}
            onClick={() => {
              link(target, anchor);
              setTarget('');
              setAnchor('auto');
            }}
          >
            {t(source ? 'diagram.targetPick' : 'diagram.sourcePick')}
          </button>
        </div>
      </details>
    </ToolOptions>
  );
  return (
    <>
      <ShapePalette
        ref={paletteRef}
        focusCanvas={focusCanvas}
        locale={locale}
        tool={tool}
        activate={activate}
        writable={!!available.length}
        repeat={repeat}
        setRepeat={setRepeat}
        inkControls={
          <InkBar
            locale={locale}
            mode={tool === 'freehand' ? inkTool : 'pen'}
            options={inkOptions}
            ink={ink}
            onChange={(next) => {
              setInk(next);
              if (
                available.length &&
                (tool !== 'freehand' ||
                  isEraser(inkTool) ||
                  inkTool === 'points')
              )
                activate('freehand');
            }}
          />
        }
        drawingTools={
          <DrawingTools
            locale={locale}
            active={
              tool === 'freehand'
                ? inkTool
                : tool === 'select'
                  ? 'select'
                  : null
            }
            choose={(next) => {
              activate('freehand', next);
              focusCanvas();
            }}
            select={() => {
              activate('select');
              focusCanvas();
            }}
            writable={!!available.length}
            points={pointControls}
          />
        }
        connectionActive={connectionActive}
        connectionTools={(query, actionsContainer) => (
          <ConnectionPalette
            locale={locale}
            options={options}
            active={isDrawing(tool)}
            writable={!!available.length}
            query={query}
            actionsContainer={actionsContainer}
            tool={tool}
            activate={activate}
            connectionExtra={
              <>
                <button
                  type="button"
                  className="button compact junction-tool"
                  title={t('shape.junction')}
                  disabled={!available.length}
                  aria-pressed={tool === 'junction'}
                  onClick={() => activate('junction')}
                >
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 28 28"
                    aria-hidden="true"
                  >
                    <path
                      d="M 2 14 H 26 M 14 2 V 26"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <circle cx="14" cy="14" r="4" fill="currentColor" />
                  </svg>
                  <span>{t('shape.junction')}</span>
                </button>
                {connectionOptions}
              </>
            }
            onChoose={(next) => {
              activate(next.arrow ? 'arrow' : 'line');
              setOptions(next);
            }}
          />
        )}
      />
      {(tool === 'freehand' ||
        (multipleLayers && isShapeKind(tool) && !connectionActive)) && (
        <div
          className="tool-context"
          role="group"
          aria-label={t('diagram.toolOptions')}
        >
          {tool === 'freehand' && (
            <span className="field-help ink-help">
              {t(inkTool === 'pen' ? 'freehand.help' : `ink.${inkTool}Help`)}
            </span>
          )}
          {multipleLayers && (
            <label>
              {t('diagram.layer')}
              <select
                value={layerId}
                onChange={(e) => setLayer(e.target.value)}
              >
                {available.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {!available.length && (
        <p className="diagram-guidance" role="status">
          {t('diagram.error.layer')}
        </p>
      )}
    </>
  );
}
function AnchorSelect({
  locale,
  label,
  value,
  onChange,
  node,
}: {
  locale: string;
  label: MessageKey;
  value: Anchor;
  onChange: (value: Anchor) => void;
  node?: SceneNode;
}) {
  const choices = new Map<string, Anchor>();
  const anchors = node
    ? [
        'auto' as const,
        ...connectionPortsForNode(node).map((port) => port.anchor),
      ]
    : ['auto' as const, ...PORT_ANCHORS];
  for (const anchor of [...anchors, value])
    choices.set(portAnchorId(anchor), anchor);
  return (
    <label>
      {translate(locale, label)}
      <select
        value={portAnchorId(value)}
        onChange={(e) => onChange(parsePortAnchor(e.target.value))}
      >
        {[...choices].map(([id, anchor]) => (
          <option key={id} value={id}>
            {node?.kind === 'junction'
              ? translate(locale, 'ports.center')
              : portAnchorLabel(locale, anchor)}
          </option>
        ))}
      </select>
    </label>
  );
}
function RoutingSelect({
  locale,
  value,
  onChange,
}: {
  locale: string;
  value: ConnectionOptions['routing'];
  onChange: (value: ConnectionOptions['routing']) => void;
}) {
  return (
    <label>
      {translate(locale, 'diagram.routing')}
      <select
        value={value}
        onChange={(e) =>
          onChange(e.target.value as ConnectionOptions['routing'])
        }
      >
        {(['straight', 'orthogonal', 'curved'] as const).map((k) => (
          <option key={k} value={k}>
            {translate(locale, `routing.${k}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
/** Keep local incomplete input while accepting external undo and editing updates. */
function useLiveValue<T>(source: T): [T, (value: T) => void] {
  const signature = JSON.stringify(source);
  const [seen, setSeen] = useState(signature);
  const [value, setValue] = useState(source);
  if (signature !== seen) {
    setSeen(signature);
    if (JSON.stringify(value) !== signature) setValue(source);
  }
  return [value, setValue];
}

/** Keep rounded presentation separate from the precise stored geometry. */
function GeometryInput({
  value,
  min,
  max = 1e12,
  onChange,
}: {
  max?: number;
  value: number;
  min: number;
  onChange: (value: number) => void;
}) {
  const display = (number: number) => String(Number(number.toFixed(2)));
  const [seen, setSeen] = useState(value);
  const [draft, setDraft] = useState(() => display(value));
  if (value !== seen) {
    setSeen(value);
    // Preserve a field's own live echo, including trailing decimal input.
    if (draft.trim() === '' || Number(draft) !== value)
      setDraft(display(value));
  }
  return (
    <input
      type="number"
      required
      min={min}
      max={max}
      step="any"
      value={draft}
      onChange={(event) => {
        setDraft(event.currentTarget.value);
        if (
          event.currentTarget.value !== '' &&
          event.currentTarget.validity.valid
        )
          onChange(event.currentTarget.valueAsNumber);
      }}
      onBlur={() => setDraft(display(value))}
    />
  );
}

export function ElementDialog({
  project,
  page,
  portNodes,
  styles,
  id,
  locale,
  onCancel,
  onApply,
  panel = false,
  focusText,
  onDraftChange,
  onEditChart,
  grips,
}: {
  grips?: Point[];
  panel?: boolean;
  focusText?: TextFocusRequest & { region: TextRegionTarget | null };
  onDraftChange?: (dirty: boolean) => void;
  onEditChart: () => void;
  project: Project;
  page: Page;
  portNodes: readonly SceneNode[];
  styles: Style[];
  id: string;
  locale: string;
  onCancel: () => void;
  onApply: (command: EditCommand) => boolean;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const node = page.nodes.find((n) => n.id === id),
    edge = page.connections.find((e) => e.id === id);
  const chart = node?.kind === DATA_CHART_KIND;
  const devicePaint =
    node && supportsDeviceStyle(node.kind)
      ? shapeRegistry[node.kind].paint
      : undefined;
  const [tab, setTab] = useState(
    node && ['container', 'table'].includes(node.kind) ? 'text' : 'format',
  );
  const [lastFocus, setLastFocus] = useState<typeof focusText>();
  if (lastFocus !== focusText) {
    setLastFocus(focusText);
    if (focusText) setTab('text');
  }
  const focusTitle = focusText?.region?.type === 'container-title';
  const [textRegions, setTextRegions] = useLiveValue<TextRegions | null>(
    node ? defaultTextRegions(node) : null,
  );
  const tabId = useId();
  const sessionId = useId();
  useEffect(() => {
    onDraftChange?.(false);
    return () => onDraftChange?.(false);
  }, [onDraftChange]);
  const initialLink = elementLink(project, id);
  const [link, setLink] = useLiveValue<LinkTarget | null>(
    initialLink.state === 'ready' ? initialLink.target : null,
  );
  const [geometry, setGeometry] = useLiveValue(node?.geometry);
  const line = node && isDrawing(node.kind);
  const [startArrow, setStartArrow] = useLiveValue(
    node ? jsonObject(node.extensions[LINE_KEY]).startArrow === true : false,
  );
  const [endArrow, setEndArrow] = useLiveValue(
    node
      ? typeof jsonObject(node.extensions[LINE_KEY]).endArrow === 'boolean'
        ? jsonObject(node.extensions[LINE_KEY]).endArrow === true
        : node.kind === 'arrow'
      : false,
  );
  const [failed, setFailed] = useState(false);
  const [appearance, setAppearance] = useLiveValue(
    resolveAppearance(
      (node ?? edge)!,
      styles,
      node ? undefined : CONNECTION_KEY,
    ),
  );
  const noFill = appearance.fill.toLowerCase() === 'none';
  const [options, setOptions] = useLiveValue(
    edge ? readConnection(edge) : DEFAULT_CONNECTION,
  );
  const [richText, setRichText] = useLiveValue(
    readRichText((node ?? edge)!) ??
      fromPlainText(
        node ? String(node.content.text ?? '') : options.label,
        appearance.align,
      ),
  );
  function publish(command: EditCommand, field?: string) {
    setFailed(
      !onApply(field ? groupEdit(command, `${sessionId}:${field}`) : command),
    );
  }
  function changeAppearance(
    key: keyof Appearance,
    value: Appearance[keyof Appearance],
    valid = true,
  ) {
    setAppearance({ ...appearance, [key]: value });
    if (valid)
      publish(
        { type: 'format', ids: [id], patch: { [key]: value } },
        `style:${key}`,
      );
  }
  function changeGeometry(value: Geometry, field?: string) {
    setGeometry(value);
    const key = (['x', 'y', 'width', 'height', 'rotation'] as const).find(
      (key) => field === `geometry:${key}`,
    );
    const next = key && node ? { ...node.geometry, [key]: value[key] } : value;
    if (
      ![next.x, next.y, next.width, next.height, next.rotation].every(
        (v) => Number.isFinite(v) && Math.abs(v) <= 1e12,
      ) ||
      next.width < 8 ||
      next.height < (line ? 1 : 8)
    )
      return;
    publish(
      {
        type: 'transform',
        geometries: {
          [id]: { ...next, rotation: normalizedRotation(next.rotation) },
        },
      },
      field,
    );
  }
  function changeOptions(value: ConnectionOptions) {
    if (!edge) return;
    setOptions(value);
    publish({
      type: 'updateConnection',
      id,
      options: { ...value, label: readConnection(edge).label },
      style: resolveAppearance(edge, styles, CONNECTION_KEY),
    });
  }
  function changeArrows(start: boolean, end: boolean) {
    if (!node) return;
    setStartArrow(start);
    setEndArrow(end);
    publish({
      type: 'updateNode',
      id,
      text: String(node.content.text ?? ''),
      style: resolveAppearance(node, styles),
      startArrow: start,
      endArrow: end,
    });
  }
  const color = (key: 'stroke' | 'textColor') => (
    <label>
      {t(`diagram.${key}`)}
      <input
        type="color"
        value={appearance[key].startsWith('#') ? appearance[key] : '#ffffff'}
        onChange={(e) => changeAppearance(key, e.target.value)}
      />
    </label>
  );
  const number = (
    key: 'strokeWidth' | 'fontSize' | 'opacity' | 'cornerRadius',
    min: number,
    max: number,
    step = 1,
  ) => (
    <label>
      {t(`diagram.${key}`)}
      <input
        type="number"
        required
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(appearance[key]) ? appearance[key] : ''}
        onChange={(e) =>
          changeAppearance(
            key,
            e.currentTarget.valueAsNumber,
            e.currentTarget.value !== '' && e.currentTarget.validity.valid,
          )
        }
      />
    </label>
  );
  return (
    <PropertySurface
      panel={panel}
      title={t('diagram.properties')}
      onCancel={onCancel}
    >
      <form
        className={`element-form ${panel ? 'office-property-form' : ''}`}
        onSubmit={(event) => event.preventDefault()}
      >
        {panel && (
          <div
            className="office-property-tabs"
            role="tablist"
            aria-label={t('office.properties')}
            onKeyDown={(event) => {
              if (
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
              )
                return;
              event.preventDefault();
              const tabs = ['format', 'text', 'links'];
              const buttons = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  'button',
                ),
              ];
              const focused = buttons.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? 2
                    : ((focused < 0 ? tabs.indexOf(tab) : focused) +
                        (event.key === 'ArrowRight' ? 1 : 2)) %
                      3;
              setTab(tabs[next]);
              event.currentTarget
                .querySelectorAll<HTMLButtonElement>('button')
                .item(next)
                ?.focus();
            }}
          >
            {['format', 'text', 'links'].map((value) => (
              <button
                type="button"
                role="tab"
                key={value}
                id={`${tabId}-${value}`}
                aria-selected={tab === value}
                aria-controls={`${tabId}-${value}-panel`}
                tabIndex={tab === value ? 0 : -1}
                onClick={() => setTab(value)}
              >
                {t(
                  value === 'text' && chart
                    ? 'chart.title'
                    : (`office.property.${value}` as MessageKey),
                )}
              </button>
            ))}
          </div>
        )}
        <div
          data-property-tab="text"
          id={`${tabId}-text-panel`}
          role={panel ? 'tabpanel' : undefined}
          aria-labelledby={panel ? `${tabId}-text` : undefined}
          hidden={panel && tab !== 'text'}
        >
          {textRegions && (
            <TextRegionsEditor
              value={textRegions}
              titleFocus={focusTitle ? focusText : undefined}
              base={appearance}
              locale={locale}
              onChange={(value, field) => {
                setTextRegions(value);
                if (node)
                  publish(
                    {
                      type: 'updateNode',
                      id,
                      text: String(node.content.text ?? ''),
                      textRegions: value,
                      style: resolveAppearance(node, styles),
                    },
                    field,
                  );
              }}
            />
          )}
          {chart && (
            <button
              type="button"
              className="button compact"
              onClick={onEditChart}
            >
              {t('chart.edit')}
            </button>
          )}
          {!chart && node?.kind !== 'table' && (
            <fieldset className="label-editor">
              <legend>
                {t(
                  node?.kind === 'container'
                    ? 'regions.containerBody'
                    : 'text.heading',
                )}
              </legend>
              <RichTextEditor
                value={richText}
                focusRequest={focusTitle ? undefined : focusText}
                base={appearance}
                locale={locale}
                onChange={(value) => {
                  setRichText(value);
                  publish({ type: 'richText', id, value }, 'body-text');
                }}
              />
              {node && (
                <LabelPositionField
                  item={node}
                  styles={styles}
                  locale={locale}
                  onApply={publish}
                />
              )}
            </fieldset>
          )}
        </div>
        <div
          data-property-tab="links"
          id={`${tabId}-links-panel`}
          role={panel ? 'tabpanel' : undefined}
          aria-labelledby={panel ? `${tabId}-links` : undefined}
          hidden={panel && tab !== 'links'}
        >
          <LinkFields
            project={project}
            value={link}
            initial={initialLink}
            locale={locale}
            onChange={(value) => {
              setLink(value);
              if (validLinkTarget(project, value))
                publish(
                  {
                    type: 'link',
                    id,
                    link: { target: value, actionId: crypto.randomUUID() },
                  },
                  value?.type === 'url' ? 'link-url' : undefined,
                );
            }}
          />
        </div>
        {failed && <p role="alert">{t('diagram.error.invalid')}</p>}
        <div
          data-property-tab="format"
          id={`${tabId}-format-panel`}
          role={panel ? 'tabpanel' : undefined}
          aria-labelledby={panel ? `${tabId}-format` : undefined}
          hidden={panel && tab !== 'format'}
        >
          <details
            className="element-advanced"
            open={panel || node?.kind === 'freehand' ? true : undefined}
          >
            <summary>{t('text.advanced')}</summary>
            <div className="element-fields">
              {devicePaint && (
                <label>
                  {t('diagram.deviceStyle')}
                  <select
                    value={noFill ? 'outline' : appearance.deviceStyle}
                    onChange={(event) => {
                      const deviceStyle = deviceStyles.find(
                        (option) => option === event.currentTarget.value,
                      );
                      if (!deviceStyle) return;
                      publish({
                        type: 'format',
                        ids: [id],
                        patch:
                          deviceStyle === 'color' && noFill
                            ? { deviceStyle, fill: devicePaint.appearance.fill }
                            : { deviceStyle },
                      });
                    }}
                  >
                    {deviceStyles.map((style) => (
                      <option key={style} value={style}>
                        {t(`diagram.deviceStyle.${style}`)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {geometry &&
                (['x', 'y', 'width', 'height', 'rotation'] as const).map(
                  (key) => (
                    <label key={key}>
                      {t(`editing.${key}`)}
                      <GeometryInput
                        min={
                          key === 'width'
                            ? 8
                            : key === 'height'
                              ? line
                                ? 1
                                : 8
                              : -1e12
                        }
                        value={node?.geometry[key] ?? geometry[key]}
                        onChange={(value) =>
                          changeGeometry(
                            {
                              ...geometry,
                              [key]: value,
                            },
                            `geometry:${key}`,
                          )
                        }
                      />
                    </label>
                  ),
                )}
              {geometry && (
                <fieldset className="transform-controls">
                  <legend>{t('transform.heading')}</legend>
                  <p className="field-help">{t('transform.help')}</p>
                  {transformActions.map((action) => (
                    <button
                      type="button"
                      className="button compact"
                      key={action}
                      onClick={() => {
                        changeGeometry(
                          transformedGeometry(
                            node?.geometry ?? geometry,
                            action,
                          ),
                        );
                      }}
                    >
                      {t(`transform.${action}`)}
                    </button>
                  ))}
                </fieldset>
              )}
              {line && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={startArrow}
                      onChange={(e) => changeArrows(e.target.checked, endArrow)}
                    />
                    {t('editing.startArrow')}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={endArrow}
                      onChange={(e) =>
                        changeArrows(startArrow, e.target.checked)
                      }
                    />
                    {t('editing.endArrow')}
                  </label>
                </>
              )}

              {node && (
                <FillField
                  nodes={[node]}
                  styles={styles}
                  locale={locale}
                  onApply={publish}
                />
              )}
              {color('stroke')}
              {number('strokeWidth', 0, 32)}
              {number('opacity', 0, 1, 0.05)}
              {node &&
                !['freehand', 'text', 'line', 'arrow'].includes(node.kind) &&
                number('cornerRadius', 0, 128)}
              {edge && (
                <>
                  <ConnectionStyleFields
                    locale={locale}
                    options={options}
                    onChange={changeOptions}
                  />
                  <RoutingSelect
                    locale={locale}
                    value={options.routing}
                    onChange={(routing) =>
                      changeOptions({ ...options, routing })
                    }
                  />
                  {grips && (
                    <>
                      <span className="field-help">
                        {t(
                          options.routing === 'curved'
                            ? 'diagram.curveHelp'
                            : 'diagram.bendHelp',
                        )}
                      </span>
                      {grips.map((point, index) =>
                        (['x', 'y'] as const).map((axis) => (
                          <label key={index + axis}>
                            {translate(locale, 'diagram.controlPoint', {
                              number: index + 1,
                              axis: axis.toUpperCase(),
                            })}
                            <GeometryInput
                              value={point[axis]}
                              min={-1e9}
                              max={1e9}
                              onChange={(value) =>
                                publish(
                                  {
                                    type: 'bends',
                                    id,
                                    points: grips.map((p, i) =>
                                      i === index ? { ...p, [axis]: value } : p,
                                    ),
                                  },
                                  'bend:' + index + axis,
                                )
                              }
                            />
                          </label>
                        )),
                      )}
                      <button
                        type="button"
                        disabled={!edge.waypoints.length}
                        onClick={() =>
                          publish({ type: 'bends', id, points: [] })
                        }
                      >
                        {t('diagram.resetBends')}
                      </button>
                    </>
                  )}
                  <AnchorSelect
                    locale={locale}
                    label="ports.source"
                    node={portNodes.find((node) => node.id === edge.sourceId)}
                    value={options.sourceAnchor}
                    onChange={(sourceAnchor) =>
                      changeOptions({ ...options, sourceAnchor })
                    }
                  />
                  <AnchorSelect
                    locale={locale}
                    label="ports.target"
                    node={portNodes.find((node) => node.id === edge.targetId)}
                    value={options.targetAnchor}
                    onChange={(targetAnchor) =>
                      changeOptions({ ...options, targetAnchor })
                    }
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={options.startArrow === true}
                      onChange={(e) =>
                        changeOptions({
                          ...options,
                          startArrow: e.target.checked,
                          ...(options.sourceMarker !== undefined
                            ? {
                                sourceMarker: e.target.checked
                                  ? ('arrow' as const)
                                  : ('none' as const),
                              }
                            : {}),
                        })
                      }
                    />
                    {t('editing.startArrow')}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={options.arrow}
                      onChange={(e) =>
                        changeOptions({
                          ...options,
                          arrow: e.target.checked,
                          ...(options.targetMarker !== undefined
                            ? {
                                targetMarker: e.target.checked
                                  ? 'arrow'
                                  : 'none',
                              }
                            : {}),
                        })
                      }
                    />
                    {t('editing.endArrow')}
                  </label>
                </>
              )}
            </div>
          </details>
        </div>
        {!panel && (
          <div className="dialog-actions">
            <button type="button" className="button" onClick={onCancel}>
              {t('office.close')}
            </button>
          </div>
        )}
      </form>
    </PropertySurface>
  );
}
