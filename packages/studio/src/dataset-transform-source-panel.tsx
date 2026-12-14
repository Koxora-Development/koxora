import { useLayoutEffect, useRef, useState } from 'react';
import {
  remapDatasetTransformRecipe,
  suggestDatasetTransformFieldMapping,
  type DatasetTransformFieldMapping,
  type DatasetTransformRecipe,
  type DatasetTransformSourceField,
} from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Dataset } from '@koxora/project';

export function DatasetTransformSourcePanel({
  locale,
  candidates,
  sourceFields,
  recipe,
  stale,
  onPreview,
  onCancel,
}: {
  locale: string;
  candidates: readonly Dataset[];
  sourceFields: readonly DatasetTransformSourceField[];
  recipe: DatasetTransformRecipe;
  stale: boolean;
  onPreview: (target: Dataset, recipe: DatasetTransformRecipe) => void;
  onCancel: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const [selection, setSelection] = useState<{
    target: Dataset;
    mapping: DatasetTransformFieldMapping;
  } | null>(null);
  const targetSelect = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => targetSelect.current?.focus(), []);

  const targetChanged =
    selection !== null && !candidates.includes(selection.target);
  const active = targetChanged ? null : selection;
  const remapped =
    active && !stale
      ? remapDatasetTransformRecipe(
          recipe,
          sourceFields,
          active.target,
          active.mapping,
        )
      : null;

  function labels(names: readonly string[]): string[] {
    const counts = new Map<string, number>();
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    return names.map((name, index) =>
      counts.get(name) === 1
        ? name
        : t('data.transform.numberedColumn', { name, number: index + 1 }),
    );
  }

  const datasetLabels = labels(candidates.map(({ title }) => title));
  const sourceLabels = labels(sourceFields.map(({ name }) => name));
  const targetLabels = labels(
    active?.target.fields.map(({ name }) => name) ?? [],
  );
  const targetOptions =
    active?.target.fields.map((field, index) => ({
      field,
      label: targetLabels[index],
    })) ?? [];
  const usedFields = new Set(Object.values(active?.mapping ?? {}));

  return (
    <>
      <div className="project-data-body">
        <label className="project-data-field">
          {t('data.transform.targetDataset')}
          <select
            ref={targetSelect}
            value={active?.target.id ?? ''}
            disabled={stale || candidates.length === 0}
            onChange={(event) => {
              const target = candidates.find(
                ({ id }) => id === event.currentTarget.value,
              );
              if (!target) return;
              setSelection({
                target,
                mapping: suggestDatasetTransformFieldMapping(
                  sourceFields,
                  target,
                ),
              });
            }}
          >
            <option value="" disabled>
              {t(
                candidates.length
                  ? 'data.transform.chooseTarget'
                  : 'data.transform.unavailableChoice',
              )}
            </option>
            {candidates.map(({ id }, index) => (
              <option key={id} value={id}>
                {datasetLabels[index]}
              </option>
            ))}
          </select>
        </label>
        {active && sourceFields.length > 0 && (
          <>
            <p className="project-data-meta">
              {t('data.transform.mappingHelp')}
            </p>
            <div className="project-data-fields">
              {sourceFields.map((source, sourceIndex) => {
                const match = active.mapping[source.id] ?? '';
                const options = targetOptions.filter(
                  ({ field }) => field.type === source.type,
                );
                const sourceName =
                  source.position === undefined
                    ? sourceLabels[sourceIndex]
                    : t('data.transform.numberedColumn', {
                        name: source.name,
                        number: source.position,
                      });
                return (
                  <label key={source.id} className="project-data-field">
                    {t('data.transform.mapColumn', { name: sourceName })}
                    <select
                      value={match}
                      disabled={stale || options.length === 0}
                      onChange={(event) => {
                        setSelection({
                          target: active.target,
                          mapping: {
                            ...active.mapping,
                            [source.id]: event.currentTarget.value,
                          },
                        });
                      }}
                    >
                      <option value="" disabled={!match}>
                        {options.length
                          ? t(
                              match
                                ? 'data.transform.none'
                                : 'data.transform.chooseColumn',
                            )
                          : t('data.transform.missingColumnType', {
                              type: t(`data.type.${source.type}`),
                            })}
                      </option>
                      {options.map(({ field, label }) => (
                        <option
                          key={field.id}
                          value={field.id}
                          disabled={
                            field.id !== match && usedFields.has(field.id)
                          }
                        >
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          </>
        )}
      </div>
      {(stale || targetChanged) && (
        <p className="error project-data-error" role="alert">
          {t('data.transform.error.stale')}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onCancel}>
          {t('project.cancel')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!remapped}
          onClick={() => {
            if (active && remapped) onPreview(active.target, remapped);
          }}
        >
          {t('data.transform.previewRecipe')}
        </button>
      </div>
    </>
  );
}
