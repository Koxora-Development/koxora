import {
  appearanceResolver,
  CONNECTION_KEY,
  layerStates,
  MAX_CHART_ROWS,
} from '@koxora/editor-core';
import type { Page, Project } from '@koxora/project';
import { translate } from '@koxora/i18n';
import { DiagramExportError } from './diagram-export';

// Exclude objects at the source, before calculating bounds, link targets,
// chart projections, accessible labels or SVG clip paths.
export function htmlSelection(project: Project, omitted: ReadonlySet<string>) {
  const styles = [
    ...project.themes.flatMap(({ styles }) => styles),
    ...project.documents.flatMap(({ styles }) => styles),
  ];
  const appearance = appearanceResolver(styles);
  return {
    styles,
    select(page: Page): Page {
      const layers = page.layers.map((l) =>
        omitted.has(l.id) ? { ...l, visible: false } : l,
      );
      const states = layerStates(layers);
      const nodes = page.nodes.filter(
        (n) => states.get(n.layerId)?.visible && appearance(n).opacity > 0,
      );
      const ids = new Set(nodes.map((n) => n.id));
      const connections = page.connections.filter(
        (c) =>
          states.get(c.layerId)?.visible &&
          appearance(c, CONNECTION_KEY).opacity > 0 &&
          (!c.sourceId || ids.has(c.sourceId)) &&
          (!c.targetId || ids.has(c.targetId)),
      );
      return { ...page, layers, nodes, connections };
    },
  };
}

export function usedLayers(page: Page) {
  const parents = new Map(page.layers.map((l) => [l.id, l.parentId]));
  const ids = new Set<string>();
  for (const item of [...page.nodes, ...page.connections]) {
    let id: string | undefined = item.layerId;
    while (id && !ids.has(id)) {
      ids.add(id);
      id = parents.get(id);
    }
  }
  return page.layers.filter((l) => ids.has(l.id));
}

const css = `
  .viewer-tools, .page-controls, .viewer-filter {display:flex;align-items:center;gap:.45rem 1rem;flex-wrap:wrap}
  .viewer-tools{position:sticky;top:0;z-index:2;background:var(--viewer-background);padding:.5rem 0}
  .viewer-tools button{border:1px solid var(--viewer-line);color:var(--viewer-ink);background:var(--viewer-surface);font:inherit;border-radius:.4rem;padding:.3rem .6rem}
  .viewer-tools label,.viewer-filter label{display:flex;align-items:center;gap:.35rem;min-height:2.35rem;cursor:pointer}
  .viewer-tools input,.viewer-filter input{accent-color:var(--viewer-accent)}
  .viewer-filter{border:1px solid var(--viewer-line);border-radius:.5rem;margin:.5rem 0;min-width:0;max-height:12rem;overflow:auto}
  .viewer-filter legend{font-weight:600}
  .viewer-tools:has(:checked) .enter, .viewer-tools:not(:has(:checked)) .leave{display:none}
  .page-controls{display:none;justify-content:space-between;margin-block:.5rem}
  body:has(#present:checked){max-width:none;padding:.75rem}
  form:has(#present:checked) .page-controls{display:flex}
  form:has(#present:checked) nav:not(:target),
  form:has(#present:checked) nav:target ~ main,
  form:has(#present:checked) main:not(:has(:target)) section:not(:first-child),
  form:has(#present:checked) main:has(:target) section:not(:target):not(:has(:target)){display:none}
  form:has(#present:checked) .diagram{--viewport-height:72vh}
  section,nav,.diagram-target, a, input, button, summary{scroll-margin-block-start:6rem}
  .chart-values:has(input:checked) .no-values{display:none}
  @media(max-width:32rem){.viewer-tools{position:static}}
`;
export function viewerControls(
  output: Document,
  locale: string,
  values: boolean,
) {
  const form = output.createElement('form');
  const controls = output.createElement('div');
  controls.className = 'viewer-tools';
  const label = output.createElement('label');
  const box = output.createElement('input');
  box.type = 'checkbox';
  box.id = 'present';
  const enter = output.createElement('span'),
    leave = output.createElement('span');
  enter.className = 'enter';
  leave.className = 'leave';
  enter.textContent = translate(locale, 'htmlExport.present');
  leave.textContent = translate(locale, 'htmlExport.exit');
  label.append(box, enter, leave);
  const reset = output.createElement('button');
  reset.type = 'reset';
  reset.textContent = translate(locale, 'htmlExport.reset');
  controls.append(label, reset);
  form.append(controls, ...output.body.children);
  output.body.append(form);
  const sections = Array.from(form.querySelectorAll('section'));
  sections.forEach((section, i) => {
    if (sections.length < 2) return;
    const links = output.createElement('div');
    links.className = 'page-controls';
    for (const offset of [-1, 1]) {
      const other = sections[i + offset];
      if (!other) continue;
      const a = output.createElement('a');
      a.href = '#' + other.id;
      a.textContent = translate(
        locale,
        offset === 1 ? 'htmlExport.next' : 'htmlExport.previous',
      );
      links.append(a);
    }
    section.prepend(links);
  });
  const style = output.createElement('style');
  style.textContent =
    css +
    (values
      ? Array.from(
          { length: MAX_CHART_ROWS },
          (_, i) =>
            `.chart-values:has(.value-${i}:not(:checked)) tbody tr:nth-child(${i + 1}){display:none}`,
        ).join('\n')
      : '');
  output.head.append(style);
}

function fieldset(output: Document, title: string) {
  const group = output.createElement('fieldset');
  group.className = 'viewer-filter';
  const legend = output.createElement('legend');
  legend.textContent = title;
  group.append(legend);
  return group;
}
function toggle(group: HTMLElement, name: string, key: string) {
  const label = group.ownerDocument.createElement('label'),
    box = group.ownerDocument.createElement('input');
  box.type = 'checkbox';
  box.defaultChecked = true;
  box.className = key;
  label.append(box, name);
  group.append(label);
  return label;
}
export function chartFilters(details: HTMLElement, locale: string) {
  const output = details.ownerDocument;
  const rows = details.querySelectorAll('tbody tr');
  if (!rows.length) return;
  if (rows.length > MAX_CHART_ROWS) throw new DiagramExportError('limit');
  const filters = fieldset(
    output,
    translate(locale, 'htmlExport.filterValues'),
  );
  rows.forEach((row, i) =>
    toggle(
      filters,
      i + 1 + ' · ' + (row.firstElementChild?.textContent ?? ''),
      'value-' + i,
    ),
  );
  const none = output.createElement('p');
  none.className = 'no-values';
  none.textContent = translate(locale, 'htmlExport.none');
  details.querySelector('summary')!.after(filters, none);
}

export function layerControls(
  section: HTMLElement,
  page: Page,
  locale: string,
  index: number,
) {
  const output = section.ownerDocument;
  const layers = usedLayers(page);
  if (layers.length > 128) throw new DiagramExportError('limit');
  const keys = new Map(
    layers.map((l, i) => [l.id, 'layer-' + index + '-' + i]),
  );
  const parents = new Map(layers.map((l) => [l.id, l.parentId]));
  const group = fieldset(output, translate(locale, 'htmlExport.layers'));
  const style = output.createElement('style');
  const classes = new Map<string, string[]>();
  const ids = new Map(page.nodes.map((n) => [n.id, n.layerId]));
  for (const l of layers) {
    const key = keys.get(l.id)!;
    const label = toggle(group, l.title, key);
    let ancestor = l.parentId;
    while (ancestor && keys.has(ancestor)) {
      label.classList.add('on-' + keys.get(ancestor));
      ancestor = parents.get(ancestor);
    }
    style.append(
      `form:has(input.${key}:not(:checked)) .on-${key}{display:none}\n`,
    );
  }
  output.head.append(style);
  section.append(group);
  const edges = new Map(page.connections.map((e) => [e.id, e]));
  for (const item of [...page.nodes, ...page.connections]) {
    const names = new Set<string>();
    const sources = [item.layerId];
    const edge = edges.get(item.id);
    if (edge?.sourceId) sources.push(ids.get(edge.sourceId)!);
    if (edge?.targetId) sources.push(ids.get(edge.targetId)!);
    for (const first of sources) {
      let current: string | undefined = first;
      while (current && keys.has(current)) {
        const key = 'on-' + keys.get(current);
        if (names.has(key)) break;
        names.add(key);
        current = parents.get(current);
      }
    }
    classes.set(item.id, [...names]);
  }
  return classes;
}
