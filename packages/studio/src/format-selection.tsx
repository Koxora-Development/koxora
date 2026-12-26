import {
  MIN_SIZE,
  isShapeKind,
  isDrawing,
  transformActions,
  transformedGeometry,
  rotatedGeometries,
} from '@koxora/editor-core';
import { PropertySurface } from './property-surface';
import { FontSelect } from './font-controls';
import { FillField } from './fill-field';
import { translate, type MessageKey } from '@koxora/i18n';
import { useState } from 'react';
import {
  CONNECTION_KEY,
  resolveAppearance,
  readRichText,
  readTextRegions,
  fromPlainText,
  tableCellAnchor,
  tableCellRichText,
  TEXT_ATTRIBUTES,
  type Appearance,
  type EditCommand,
} from '@koxora/editor-core';
import type { Page, Style } from '@koxora/project';
export function FormatSelection({
  ids,
  page,
  styles,
  locale,
  onApply,
  onClose,
  panel = false,
}: {
  panel?: boolean;
  ids: string[];
  page: Page;
  styles: Style[];
  locale: string;
  onApply: (command: EditCommand) => boolean;
  onClose: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [failed, setFailed] = useState(false);
  const nodes = page.nodes.filter((n) => ids.includes(n.id));
  const items = [
    ...nodes,
    ...page.connections.filter((edge) => ids.includes(edge.id)),
  ];
  const applicable = (key: keyof Appearance) =>
    items.filter(
      (item) =>
        !['stroke', 'strokeWidth'].includes(key) ||
        !('kind' in item && item.kind === 'text'),
    );
  function values(key: keyof Appearance) {
    return applicable(key).flatMap((item) => {
      const base = resolveAppearance(
          item,
          styles,
          'kind' in item ? undefined : CONNECTION_KEY,
        ),
        rich = readRichText(item);
      const regions =
        'kind' in item ? readTextRegions(item as Page['nodes'][number]) : null;
      const texts =
        regions?.type === 'table'
          ? regions.cells.flatMap((row, r) =>
              row.flatMap((_, c) => {
                const anchor = tableCellAnchor(regions, r, c);
                return anchor.row === r && anchor.column === c
                  ? [tableCellRichText(regions, r, c, base.align)]
                  : [];
              }),
            )
          : regions?.type === 'container'
            ? [
                regions.titleRichText ??
                  fromPlainText(regions.title, base.align),
                rich ??
                  fromPlainText(
                    String(
                      ('content' in item &&
                      item.content &&
                      typeof item.content === 'object' &&
                      !Array.isArray(item.content)
                        ? item.content.text
                        : '') ?? '',
                    ),
                    base.align,
                  ),
              ]
            : rich
              ? [rich]
              : [];
      if (texts.length && key === 'align')
        return texts.flatMap((text) => text.paragraphs.map((p) => p.align));
      if (
        texts.length &&
        TEXT_ATTRIBUTES.includes(key as (typeof TEXT_ATTRIBUTES)[number])
      )
        return texts.flatMap((text) =>
          text.paragraphs.flatMap((p) =>
            p.runs.length
              ? p.runs.map(
                  (r) => r.style[key as keyof typeof r.style] ?? base[key],
                )
              : [base[key]],
          ),
        );
      return [base[key]];
    });
  }
  function current(key: keyof Appearance) {
    const all = values(key);
    return all.length && all.every((v) => v === all[0]) ? all[0] : undefined;
  }
  function change(key: keyof Appearance, value: Appearance[keyof Appearance]) {
    setFailed(!onApply({ type: 'format', ids, patch: { [key]: value } }));
  }
  const rotations = nodes.map((n) => n.geometry.rotation);
  const rotation = rotations.every((r) => r === rotations[0])
    ? rotations[0]
    : undefined;
  return (
    <PropertySurface
      panel={panel}
      title={t('format.heading')}
      onCancel={onClose}
    >
      <p className="field-help">{t('format.help')}</p>
      {nodes.length > 0 && (
        <fieldset className="transform-controls">
          <legend>{t('transform.heading')}</legend>
          <p className="field-help">{t('transform.help')}</p>
          <label>
            {t('editing.rotation')}
            <input
              type="number"
              step="any"
              min={-1e12}
              max={1e12}
              key={String(rotation ?? 'mixed')}
              defaultValue={rotation ?? ''}
              placeholder={t('format.mixed')}
              onBlur={(e) => {
                if (
                  e.target.value === '' ||
                  !e.target.validity.valid ||
                  e.target.valueAsNumber === rotation
                )
                  return;
                setFailed(
                  !onApply({
                    type: 'transform',
                    geometries: rotatedGeometries(
                      page.nodes.filter((n) => ids.includes(n.id)),
                      e.target.valueAsNumber,
                    ),
                  }),
                );
              }}
            />
          </label>
          {nodes.length === items.length &&
            nodes.every(
              (n) =>
                isShapeKind(n.kind) &&
                !isDrawing(n.kind) &&
                n.kind !== 'junction',
            ) &&
            (['width', 'height'] as const).map((key) => {
              const first = nodes[0].geometry[key];
              const value = nodes.every((n) => n.geometry[key] === first)
                ? first
                : undefined;
              return (
                <label key={key}>
                  {t(`editing.${key}`)}
                  <input
                    type="number"
                    step="any"
                    min={MIN_SIZE}
                    max={1e12}
                    key={JSON.stringify([ids, value])}
                    defaultValue={value ?? ''}
                    placeholder={t('format.mixed')}
                    onBlur={(event) => {
                      const field = event.currentTarget;
                      if (!field.value || !field.validity.valid) {
                        field.value = value === undefined ? '' : String(value);
                        return;
                      }
                      if (field.valueAsNumber === value) return;
                      const geometries = Object.fromEntries(
                        nodes.map((n) => [
                          n.id,
                          { ...n.geometry, [key]: field.valueAsNumber },
                        ]),
                      );
                      const applied = onApply({
                        type: 'transform',
                        geometries,
                      });
                      if (!applied)
                        field.value = value === undefined ? '' : String(value);
                      setFailed(!applied);
                    }}
                  />
                </label>
              );
            })}
          {transformActions.map((action) => (
            <button
              type="button"
              key={action}
              className="button compact"
              onClick={() =>
                setFailed(
                  !onApply({
                    type: 'transform',
                    geometries: Object.fromEntries(
                      page.nodes
                        .filter((n) => ids.includes(n.id))
                        .map((n) => [
                          n.id,
                          transformedGeometry(n.geometry, action),
                        ]),
                    ),
                  }),
                )
              }
            >
              {t(`transform.${action}`)}
            </button>
          ))}
        </fieldset>
      )}
      <div className="element-fields batch-fields">
        <FillField
          nodes={nodes}
          styles={styles}
          locale={locale}
          onApply={(command) => setFailed(!onApply(command))}
        />
        {(['stroke', 'textColor'] as const)
          .filter((k) => applicable(k).length)
          .map((k) => (
            <label key={k}>
              {t(`diagram.${k}`)}
              <input
                aria-label={t(`diagram.${k}`)}
                type="color"
                value={
                  typeof current(k) === 'string' &&
                  String(current(k)).startsWith('#')
                    ? String(current(k))
                    : '#ffffff'
                }
                onChange={(e) => change(k, e.target.value)}
              />
              {current(k) === undefined && (
                <span className="mixed-value">{t('format.mixed')}</span>
              )}
            </label>
          ))}
        {applicable('textColor').length > 0 && (
          <button
            type="button"
            className="button compact"
            aria-pressed={current('textColor') === 'auto'}
            onClick={() => change('textColor', 'auto')}
          >
            {t('text.autoColor')}
          </button>
        )}
        {(['strokeWidth', 'opacity', 'fontSize'] as const)
          .filter((k) => applicable(k).length)
          .map((k) => (
            <label key={k}>
              {t(`diagram.${k}`)}
              <input
                type="number"
                key={String(current(k) ?? 'mixed')}
                defaultValue={current(k) ?? ''}
                placeholder={t('format.mixed')}
                min={k === 'fontSize' ? 8 : 0}
                max={k === 'fontSize' ? 96 : k === 'opacity' ? 1 : 32}
                step={k === 'opacity' ? 0.05 : 'any'}
                onBlur={(e) => {
                  if (e.currentTarget.validity.valid && e.target.value !== '')
                    change(k, e.target.valueAsNumber);
                }}
              />
            </label>
          ))}
        {applicable('fontFamily').length > 0 && (
          <FontSelect
            locale={locale}
            value={
              current('fontFamily') as Appearance['fontFamily'] | undefined
            }
            onChange={(font) => change('fontFamily', font)}
          />
        )}
        {(['bold', 'italic', 'underline'] as const).map((k) => {
          const key =
              k === 'bold'
                ? 'fontWeight'
                : k === 'italic'
                  ? 'fontStyle'
                  : 'textDecoration',
            on = k === 'bold' ? 700 : k === 'italic' ? 'italic' : 'underline',
            off = k === 'bold' ? 400 : k === 'italic' ? 'normal' : 'none';
          if (!applicable(key).length) return null;
          return (
            <button
              type="button"
              key={k}
              className="button compact"
              aria-pressed={
                current(key) === undefined ? 'mixed' : current(key) === on
              }
              onClick={() => change(key, current(key) === on ? off : on)}
            >
              {t(`text.${k}`)}
            </button>
          );
        })}
        {applicable('align').length > 0 && (
          <label>
            {t('diagram.align')}
            <select
              value={current('align') ?? ''}
              onChange={(e) =>
                change('align', e.target.value as Appearance['align'])
              }
            >
              <option value="" disabled>
                {t('format.mixed')}
              </option>
              {(['left', 'center', 'right'] as const).map((a) => (
                <option key={a} value={a}>
                  {t(`align.${a}`)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {failed && <p role="alert">{t('format.error')}</p>}
      <div className="dialog-actions">
        <button type="button" className="button primary" onClick={onClose}>
          {t('format.close')}
        </button>
      </div>
    </PropertySurface>
  );
}
