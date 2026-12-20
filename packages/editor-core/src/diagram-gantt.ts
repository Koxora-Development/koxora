import { MIN_SIZE } from './interaction';
import { bounded, invalid, type Graph, type Topic } from './diagram-model';
import type { ShapeKind } from './shapes';

const day = 86400000;
function iso(n: number) {
  return new Date(n * day).toISOString().slice(0, 10);
}
function parseDate(value: string, line: number) {
  if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) invalid(line);
  const result = Date.parse(value + 'T00:00:00Z') / day;
  if (!Number.isFinite(result) || iso(result) !== value) invalid(line);
  return result;
}
function name(s: string, line: number) {
  if (!s || s.length > 64 || /[<>{}\p{Cc}]/u.test(s)) invalid(line);
  return s;
}
type Task = {
  name: string;
  start: number;
  end: number;
  section: string;
  status: string;
};
/** Calendar days are counted in UTC, with an exclusive end date.
 * Resolve only earlier tasks. No implicit clock, locale or workweek. */
export function readGantt(lines: string[]): Graph {
  const tasks: Task[] = [];
  const ends = new Map<string, number>();
  let header = false,
    title = '',
    section = '',
    format = false;
  for (const [i, raw] of lines.entries()) {
    const s = raw.trim(),
      line = i + 1;
    if (!s || /^%%(?:\s|$)/.test(s)) continue;
    if (!header) {
      if (s !== 'gantt') invalid(line);
      header = true;
      continue;
    }
    if (/^dateFormat\s+YYYY-MM-DD$/.test(s) && !tasks.length && !format) {
      format = true;
      continue;
    }
    if (s.startsWith('title ') && !tasks.length && !title) {
      title = name(s.slice(6).trim(), line);
      continue;
    }
    if (s.startsWith('section ')) {
      if (section) invalid(line);
      section = name(s.slice(8).trim(), line);
      continue;
    }
    const split = s.indexOf(':');
    if (split < 1) invalid(line);
    const label = name(s.slice(0, split).trim(), line);
    const parts = s
      .slice(split + 1)
      .split(',')
      .map((p) => p.trim());
    const status = ['crit', 'active', 'done', 'milestone'].includes(parts[0])
      ? parts.shift()!
      : '';
    const id = parts.length === 3 ? parts.shift() : undefined;
    if (
      parts.length !== 2 ||
      (id !== undefined &&
        (!/^[A-Za-z_]\w{0,47}$/.test(id) ||
          ['crit', 'active', 'done', 'milestone'].includes(id) ||
          ends.has(id)))
    )
      invalid(line);
    const [from, to] = parts;
    const start = from.startsWith('after ')
      ? ends.get(from.slice(6))
      : parseDate(from, line);
    if (start === undefined) invalid(line);
    const end = /^\d{1,4}d$/.test(to)
      ? start + Number(to.slice(0, -1))
      : parseDate(to, line);
    if (
      (status === 'milestone' ? end !== start : end <= start) ||
      end > 2932896
    )
      invalid(line);
    if (id) ends.set(id, end);
    bounded(tasks.length < 100);
    tasks.push({ name: label, start, end, section, status });
    section = '';
  }
  if (!tasks.length || section) invalid(lines.length);
  const left = Math.min(...tasks.map((t) => t.start)),
    right = Math.max(left + 1, ...tasks.map((t) => t.end));
  const span = right - left;
  bounded(span <= 3660);
  const scale = Math.min(150, Math.max(MIN_SIZE, 1100 / span)),
    startX = 450,
    width = scale * span;
  const topics: Topic[] = [];
  function shape(
    kind: ShapeKind,
    title: string,
    x: number,
    y: number,
    width: number,
    height: number,
    fill: string,
  ) {
    bounded(topics.length < 250);
    topics.push({
      kind,
      title,
      fields: [],
      methods: [],
      placement: { x, y, width, height, fill },
    });
  }
  let y = 0;
  if (title) {
    shape('rectangle', title, 0, y, width + 540, 54, '#bfdbfe');
    y += 68;
  }
  // Rounding a tick to a calendar day can move two labels closer together.
  // Reserve enough complete days between labels even for short schedules.
  const ticks = Math.max(
    1,
    Math.min(12, Math.floor(span / Math.ceil(145 / scale))),
  );
  for (let i = 0; i <= ticks; i++) {
    const offset = Math.round((span * i) / ticks);
    shape(
      'rounded-rectangle',
      iso(left + offset),
      startX + offset * scale - 65,
      y,
      130,
      38,
      '#f8fafc',
    );
  }
  y += 52;
  for (const task of tasks) {
    if (task.section) {
      shape('rectangle', task.section, 0, y, width + 540, 42, '#e2e8f0');
      y += 56;
    }
    const marker = task.status === 'milestone';
    const dates = iso(task.start) + (marker ? '' : ' → ' + iso(task.end));
    shape(
      'rounded-rectangle',
      task.name + '\n' + dates,
      0,
      y,
      370,
      88,
      '#f1f5f9',
    );
    const fill =
      task.status === 'crit'
        ? '#fda4af'
        : task.status === 'done'
          ? '#86efac'
          : task.status === 'active'
            ? '#67e8f9'
            : '#a5b4fc';
    const x = startX + (task.start - left) * scale;
    if (marker) shape('diamond', '', x - 24, y + 20, 48, 48, '#fbbf24');
    else
      shape(
        'rectangle',
        '',
        x,
        y + 24,
        (task.end - task.start) * scale,
        40,
        fill,
      );
    y += 98;
  }
  return { topics, links: [], horizontal: true };
}
