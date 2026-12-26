import type { Document, Field, Node, Project } from './types';

export const DATA_CHART_KIND = 'data-chart';
export const DATA_CHART_KEY = 'org.koxora.chart';
export const DATA_CHART_FEATURE = 'data-charts-v1';
export const DATA_CHART_TYPES_FEATURE = 'data-chart-types-v2';
export const DATA_CHART_NUMERIC_FEATURE = 'data-chart-types-v3';
export const DATA_CHART_MULTIVARIATE_FEATURE = 'data-chart-types-v4';
export const DATA_CHART_BOX_FEATURE = 'data-chart-types-v5';
export const MIN_RADAR_AXES = 3;
export const MAX_RADAR_AXES = 6;

export const chartTypes = [
  'column',
  'line',
  'area',
  'pie',
  'scatter',
  'histogram',
  'bubble',
  'radar',
  'box',
] as const;
export const chartPalettes = ['studio', 'ocean', 'warm'] as const;
export type ChartType = (typeof chartTypes)[number];
export type ChartPalette = (typeof chartPalettes)[number];
export interface ChartConfig {
  type: ChartType;
  palette: ChartPalette;
}
export interface ChartBindings {
  datasetId: string;
  categoryFieldId?: string;
  valueFieldId?: string;
  sizeFieldId?: string;
  radarFieldIds?: string[];
}

export function isChartCategoryField(field: Field, type?: ChartType): boolean {
  return type === 'scatter' || type === 'bubble'
    ? field.type === 'number'
    : field.type !== 'json';
}

export function usesSampleColumn(type?: ChartType) {
  return type === 'histogram' || type === 'box';
}

export function chartProfileVersion(type: ChartType): 1 | 2 | 3 | 4 | 5 {
  if (type === 'box') return 5;
  if (type === 'bubble' || type === 'radar') return 4;
  if (type === 'scatter' || type === 'histogram') return 3;
  return type === 'area' || type === 'pie' ? 2 : 1;
}

function chartProfile(node: Node) {
  const profile = node.extensions[DATA_CHART_KEY];
  if (
    node.kind !== DATA_CHART_KIND ||
    !profile ||
    typeof profile !== 'object' ||
    Array.isArray(profile)
  )
    return null;
  return profile;
}

/** Only explicit v2 area and pie profiles claim the expanded chart semantics. */
export function hasExpandedChartProfile(node: Node): boolean {
  const profile = chartProfile(node);
  return (
    profile?.version === 2 &&
    (profile.type === 'area' || profile.type === 'pie')
  );
}

/** Only explicit v3 scatter and histogram profiles claim numeric chart semantics. */
export function hasNumericChartProfile(node: Node): boolean {
  const profile = chartProfile(node);
  return (
    profile?.version === 3 &&
    (profile.type === 'scatter' || profile.type === 'histogram')
  );
}

function hasMultivariateChartProfile(node: Node): boolean {
  const profile = chartProfile(node);
  return (
    profile?.version === 4 &&
    (profile.type === 'bubble' || profile.type === 'radar')
  );
}

function hasBoxProfile(node: Node) {
  const profile = chartProfile(node);
  return profile?.version === 5 && profile.type === 'box';
}

const profileFeatures = [
  [DATA_CHART_BOX_FEATURE, hasBoxProfile],
  [DATA_CHART_TYPES_FEATURE, hasExpandedChartProfile],
  [DATA_CHART_NUMERIC_FEATURE, hasNumericChartProfile],
  [DATA_CHART_MULTIVARIATE_FEATURE, hasMultivariateChartProfile],
] as const;

export function chartProfileFeature(node: Node): string | undefined {
  return profileFeatures.find(([, matches]) => matches(node))?.[0];
}

export function readChartConfig(node: Node): ChartConfig | null {
  const profile = chartProfile(node);
  if (!profile) return null;
  const type = chartTypes.find((type) => type === profile.type);
  const palette = chartPalettes.find((palette) => palette === profile.palette);
  return type && palette && profile.version === chartProfileVersion(type)
    ? { type, palette }
    : null;
}

function validRadarAxisCount(count: number) {
  return count >= MIN_RADAR_AXES && count <= MAX_RADAR_AXES;
}

export function readChartBindings(node: Node): ChartBindings | null {
  if (node.dataBindings.length > MAX_RADAR_AXES) return null;
  const [first] = node.dataBindings;
  if (
    !first ||
    node.dataBindings.some(({ datasetId }) => datasetId !== first.datasetId)
  )
    return null;
  const { datasetId } = first;
  const fieldIds = node.dataBindings.map(({ fieldId }) => fieldId);
  if (new Set(fieldIds).size !== fieldIds.length) return null;
  const [categoryFieldId, valueFieldId, sizeFieldId] = fieldIds;
  const profile = chartProfile(node);
  if (
    (profile?.version === 3 && profile.type === 'histogram') ||
    hasBoxProfile(node)
  ) {
    return fieldIds.length === 1
      ? { datasetId, valueFieldId: categoryFieldId }
      : null;
  }
  if (profile?.version === 4 && profile.type === 'radar') {
    return validRadarAxisCount(fieldIds.length)
      ? { datasetId, radarFieldIds: fieldIds }
      : null;
  }
  if (profile?.version === 4 && profile.type === 'bubble') {
    return fieldIds.length === 3
      ? { datasetId, categoryFieldId, valueFieldId, sizeFieldId }
      : null;
  }
  return fieldIds.length === 2
    ? { datasetId, categoryFieldId, valueFieldId }
    : null;
}

/** Serialize the editable fields to their profile's ordered node bindings. */
export function writeChartBindings(
  type: ChartType,
  {
    datasetId,
    categoryFieldId,
    valueFieldId,
    sizeFieldId,
    radarFieldIds,
  }: ChartBindings,
): Node['dataBindings'] | null {
  let fieldIds: (string | undefined)[];
  if (type === 'radar') {
    if (
      !Array.isArray(radarFieldIds) ||
      !validRadarAxisCount(radarFieldIds.length) ||
      categoryFieldId !== undefined ||
      valueFieldId !== undefined ||
      sizeFieldId !== undefined
    )
      return null;
    fieldIds = [...radarFieldIds];
  } else {
    if (
      radarFieldIds !== undefined ||
      (type !== 'bubble' && sizeFieldId !== undefined) ||
      (usesSampleColumn(type) && categoryFieldId !== undefined)
    )
      return null;
    fieldIds = usesSampleColumn(type)
      ? [valueFieldId]
      : [categoryFieldId, valueFieldId];
    if (type === 'bubble') fieldIds.push(sizeFieldId);
  }
  if (
    !fieldIds.every((fieldId) => typeof fieldId === 'string') ||
    new Set(fieldIds).size !== fieldIds.length
  )
    return null;
  return fieldIds.map((fieldId) => ({ datasetId, fieldId }));
}

/** The binding positions have already been checked when reading or writing a profile. */
export function chartFieldError(
  type: ChartType,
  fields: readonly (Field | undefined)[],
): { index: number; reason: string } | null {
  for (const [index, field] of fields.entries()) {
    if (index === 0 && !usesSampleColumn(type) && type !== 'radar') {
      if (!field || !isChartCategoryField(field, type))
        return { index, reason: 'chartCategoryField' };
    } else if (field?.type !== 'number') {
      if (type === 'radar') return { index, reason: 'chartRadarField' };
      if (type === 'bubble' && index === 2)
        return { index, reason: 'chartSizeField' };
      return { index, reason: 'chartValueField' };
    }
  }
  return null;
}

function hasDataChart(
  project: Project,
  matches = (node: Node) => node.kind === DATA_CHART_KIND,
): boolean {
  const hasChart = (document: Document) =>
    document.pages.some((page) => page.nodes.some(matches));
  return (
    project.documents.some(hasChart) ||
    project.templates.some((template) => hasChart(template.document))
  );
}

export function withDataChartFeature(project: Project): Project {
  const { manifest } = project;
  const requiredFeatures = [...manifest.requiredFeatures];
  if (!requiredFeatures.includes(DATA_CHART_FEATURE) && hasDataChart(project))
    requiredFeatures.push(DATA_CHART_FEATURE);
  for (const [feature, matches] of profileFeatures)
    if (!requiredFeatures.includes(feature) && hasDataChart(project, matches))
      requiredFeatures.push(feature);
  if (requiredFeatures.length === manifest.requiredFeatures.length)
    return project;
  return {
    ...project,
    manifest: { ...manifest, requiredFeatures },
  };
}
