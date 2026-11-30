import type { Dataset } from '@koxora/project';

const provenanceKeys = [
  'format',
  'header',
  'encoding',
  'delimiter',
  'worksheet',
] as const;

export class DatasetRefreshError extends Error {
  readonly code = 'schema';

  constructor() {
    super('schema');
  }
}

export function canRefreshDataset(dataset: Dataset): boolean {
  const { format } = dataset.source;
  return (
    (format === 'csv' ||
      format === 'tsv' ||
      format === 'xlsx' ||
      format === 'ods') &&
    dataset.fields.length > 0 &&
    dataset.fields.every((field) => field.type !== 'json')
  );
}

export function datasetProvenance(
  source: Dataset['source'],
): Dataset['source'] {
  return Object.fromEntries(
    provenanceKeys
      .filter((key) => Object.hasOwn(source, key))
      .map((key) => [key, source[key]]),
  );
}

export function withDatasetProvenance(
  source: Dataset['source'],
  provenance: Dataset['source'],
): Dataset['source'] {
  const preserved = { ...source };
  for (const key of provenanceKeys) delete preserved[key];
  return { ...preserved, ...provenance };
}

export function sameDatasetValues(
  previous: Dataset['source'],
  next: Dataset['source'],
): boolean {
  return (
    previous === next ||
    (Object.keys(previous).length === Object.keys(next).length &&
      Object.entries(previous).every(
        ([key, value]) => Object.hasOwn(next, key) && next[key] === value,
      ))
  );
}

export function sameDatasetRows(
  previous: Dataset['rows'],
  next: Dataset['rows'],
): boolean {
  return (
    previous === next ||
    (previous.length === next.length &&
      previous.every((row, index) => sameDatasetValues(row, next[index])))
  );
}

export function prepareDatasetRefresh(
  target: Dataset,
  incoming: Dataset,
  header: boolean,
): { rows: Dataset['rows']; provenance: Dataset['source'] } {
  if (
    !canRefreshDataset(target) ||
    !canRefreshDataset(incoming) ||
    !incoming.rows.length ||
    target.fields.length !== incoming.fields.length
  )
    throw new DatasetRefreshError();

  if (
    header &&
    new Set(target.fields.map(({ name }) => name)).size !== target.fields.length
  )
    throw new DatasetRefreshError();

  const mapping = target.fields.map((field, index) => {
    const source = incoming.fields[index];
    if (field.type !== source.type || (header && field.name !== source.name))
      throw new DatasetRefreshError();
    return { field, sourceId: source.id };
  });
  const rows = incoming.rows.map((row) => {
    if (Object.keys(row).length !== mapping.length)
      throw new DatasetRefreshError();
    return Object.fromEntries(
      mapping.map(({ field, sourceId }) => {
        const value = row[sourceId];
        if (
          !Object.hasOwn(row, sourceId) ||
          (value === null && !field.nullable)
        )
          throw new DatasetRefreshError();
        return [field.id, value];
      }),
    );
  });

  // Only copy the reader's inert provenance. Replace obsolete format-specific
  // keys while retaining unrelated metadata on the target's source descriptor.
  const { format, encoding, delimiter, worksheet } = incoming.source;
  const provenance = { format, header };
  return {
    rows,
    provenance:
      format === 'csv' || format === 'tsv'
        ? {
            ...provenance,
            ...(typeof encoding === 'string' ? { encoding } : {}),
            ...(typeof delimiter === 'string' ? { delimiter } : {}),
          }
        : {
            ...provenance,
            ...(typeof worksheet === 'string' ? { worksheet } : {}),
          },
  };
}
