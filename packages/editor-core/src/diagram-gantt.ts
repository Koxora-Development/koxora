import { MIN_SIZE } from './interaction';
import {
  bounded,
  DiagramTextError,
  invalid,
  type Graph,
  type Topic,
} from './diagram-model';
import type { ShapeKind } from './shapes';

export class ScheduleError extends DiagramTextError {
  constructor(
    readonly problem: 'missing' | 'cycle' | 'date' | 'constraint' | 'duplicate',
    line: number,
  ) {
    super('syntax', line);
  }
}
const day = 86400000;
function iso(n: number) {
  return new Date(n * day).toISOString().slice(0, 10);
}
function parseDate(value: string, line: number) {
  if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(value))
    throw new ScheduleError('date', line);
  const result = Date.parse(value + 'T00:00:00Z') / day;
  if (!Number.isFinite(result) || iso(result) !== value)
    throw new ScheduleError('date', line);
  return result;
}
function name(s: string, line: number) {
  if (!s || s.length > 64 || /[<>{}\p{Cc}]/u.test(s)) invalid(line);
  return s;
}
type Task = {
  id?: string;
  line: number;
  from: string;
  to: string;
  after: string[];
  name: string;
  start: number;
  end: number;
  section: string;
  status: string;
};
// Keep the declaration order for rendering. Resolve dependencies independently.
function resolveSchedule(lines: string[]) {
  const tasks: Task[] = [];
  const byId = new Map<string, Task>();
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
          ['crit', 'active', 'done', 'milestone'].includes(id)))
    )
      invalid(line);
    const [from, to] = parts;
    if (id && byId.has(id)) throw new ScheduleError('duplicate', line);
    const after = from.startsWith('after ')
      ? from.slice(6).trim().split(/\s+/u)
      : [];
    if (new Set(after).size !== after.length)
      throw new ScheduleError('duplicate', line);
    bounded(tasks.length < 100);
    const task: Task = {
      name: label,
      ...(id ? { id } : {}),
      line,
      status,
      section,
      from,
      to,
      after,
      start: 0,
      end: 0,
    };
    tasks.push(task);
    if (id) byId.set(id, task);
    section = '';
  }
  if (!tasks.length || section) invalid(lines.length);
  const visiting = new Set<Task>(),
    resolved = new Set<Task>();
  function finish(task: Task): number {
    if (resolved.has(task)) return task.end;
    const { after, from, to, line, status } = task;
    if (visiting.has(task)) throw new ScheduleError('cycle', line);
    visiting.add(task);
    task.start = after.length
      ? Math.max(
          ...after.map((id) => {
            const predecessor = byId.get(id);
            if (!predecessor) throw new ScheduleError('missing', line);
            return finish(predecessor);
          }),
        )
      : parseDate(from, line);
    task.end = /^\d{1,4}d$/.test(to)
      ? task.start + Number(to.slice(0, -1))
      : parseDate(to, line);
    if (
      task.end > 2932896 ||
      (status === 'milestone'
        ? task.end !== task.start
        : task.end <= task.start)
    )
      throw new ScheduleError('constraint', line);
    visiting.delete(task);
    resolved.add(task);
    return task.end;
  }
  tasks.forEach(finish);
  return { tasks, title };
}

export function scheduleTasks(text: string) {
  bounded(
    text.length <= 256 * 1024 &&
      new TextEncoder().encode(text).length <= 256 * 1024,
  );
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  bounded(lines.length <= 10000 && lines.every((line) => line.length <= 512));
  const model = resolveSchedule(lines);
  // Check the rendering budget before showing a preview.
  layout(model);
  return model.tasks.map((t) => ({
    ...t,
    start: iso(t.start),
    end: iso(t.end),
  }));
}

/** Replace the scheduling fields only. Never accept extra lines, IDs or directives. */
export function editSchedule(
  text: string,
  line: number,
  from: string,
  to: string,
) {
  const task = scheduleTasks(text).find((t) => t.line === line);
  if (!task || !from || !to || /[,\r\n]/u.test(from + to))
    throw new ScheduleError('constraint', line);
  const lines = text.split(/(\r\n?|\n)/);
  const pos = (line - 1) * 2;
  const raw = lines[pos];
  const colon = raw.indexOf(':');
  const before = raw.slice(0, colon + 1);
  const parts = raw.slice(colon + 1).split(',');
  lines[pos] =
    before +
    [...parts.slice(0, -2), ' ' + from.trim(), ' ' + to.trim()].join(',');
  const next = lines.join('');
  return { text: next, tasks: scheduleTasks(next) };
}

export function readGantt(lines: string[]): Graph {
  return layout(resolveSchedule(lines));
}
function layout({ tasks, title }: ReturnType<typeof resolveSchedule>) {
  const left = Math.min(2932895, ...tasks.map((t) => t.start)),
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
    sourceId?: string,
  ) {
    bounded(topics.length < 250);
    topics.push({
      ...(sourceId ? { sourceId } : {}),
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
    const identity = task.id ?? '#' + task.line;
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
      'task:' + identity,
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
    if (marker)
      shape(
        'diamond',
        '',
        x - 24,
        y + 20,
        48,
        48,
        '#fbbf24',
        'bar:' + identity,
      );
    else
      shape(
        'rectangle',
        '',
        x,
        y + 24,
        (task.end - task.start) * scale,
        40,
        fill,
        'bar:' + identity,
      );
    y += 98;
  }
  return { topics, links: [], horizontal: true };
}
