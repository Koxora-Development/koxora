import { useMemo, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Page } from '@koxora/project';
import {
  editSchedule,
  scheduleTasks,
  ScheduleError,
  DiagramTextError,
  type DiagramChange,
} from '@koxora/editor-core';
import './project-data.css';
import './schedule-dialog.css';

type Task = ReturnType<typeof scheduleTasks>[number];
const name = (task: Task) =>
  task.line + ' · ' + task.name + (task.id ? ' · ' + task.id : '');
const dates = (task: Task) =>
  task.start === task.end ? task.start : task.start + ' – ' + task.end;

export function ScheduleDialog({
  locale,
  source,
  base,
  busy,
  onApply,
  onClose,
}: {
  locale: string;
  source: string;
  base: Page;
  busy: boolean;
  onApply: (change: DiagramChange, fit: boolean) => boolean;
  onClose: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const tasks = useMemo(() => scheduleTasks(source), [source]);
  const [selected, select] = useState(0);
  const task = tasks[selected];
  const [from, setFrom] = useState(task.from);
  const [to, setTo] = useState(task.to);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ReturnType<typeof editSchedule>>();
  const changed = from !== task.from || to !== task.to;
  const reset = () => {
    setError('');
    setResult(undefined);
  };
  function review() {
    reset();
    try {
      const next = editSchedule(source, task.line, from, to);
      setResult(next);
    } catch (e) {
      setError(
        e instanceof ScheduleError
          ? translate(locale, ('schedule.' + e.problem) as MessageKey, {
              line: e.line,
            })
          : e instanceof DiagramTextError && e.code === 'size'
            ? t('export.graph.size')
            : translate(locale, 'import.graph.syntax', { line: task.line }),
      );
    }
  }
  function submit() {
    if (!result || busy) return;
    if (
      onApply(
        {
          pageId: base.id,
          title: base.title,
          remember: true,
          destination: 'current',
          source: { format: 'mmd', text: result.text },
          schedule: { base, line: task.line, from, to },
        },
        true,
      )
    )
      onClose();
    else setError(t('source.codeConflict'));
  }
  return (
    <Dialog
      title={t('schedule.menu')}
      className="project-data-dialog schedule-dialog"
      onCancel={onClose}
    >
      <div className="project-data-body">
        <label className="project-data-field">
          {t('schedule.task')}
          <select
            value={selected}
            disabled={changed}
            onChange={(event) => {
              const index = Number(event.currentTarget.value);
              select(index);
              setFrom(tasks[index].from);
              setTo(tasks[index].to);
              reset();
            }}
          >
            {tasks.map((item, index) => (
              <option key={item.line} value={index}>
                {name(item)}
              </option>
            ))}
          </select>
        </label>
        <div className="project-data-fields">
          <label className="project-data-field">
            {t('schedule.from')}
            <input
              dir="ltr"
              spellCheck={false}
              value={from}
              maxLength={512}
              onChange={(event) => {
                setFrom(event.target.value);
                reset();
              }}
            />
          </label>
          <label className="project-data-field">
            {t('schedule.to')}
            <input
              dir="ltr"
              spellCheck={false}
              value={to}
              maxLength={32}
              onChange={(event) => {
                setTo(event.target.value);
                reset();
              }}
            />
          </label>
        </div>
        <p className="project-data-meta">{t('schedule.rules')}</p>
        {error && (
          <p className="project-data-error error" role="alert">
            {error}
          </p>
        )}
        <div className="schedule-review" role="status">
          {result && (
            <>
              <strong>{t('schedule.preview')}</strong>
              <div className="project-data-cell-editor">
                <bdi>{name(task)}</bdi>
                <span dir="ltr">
                  <s>
                    {task.from}, {task.to}
                  </s>{' '}
                  →{' '}
                  <strong>
                    {result.tasks[selected].from}, {result.tasks[selected].to}
                  </strong>
                </span>
              </div>
            </>
          )}
          <ul>
            {tasks.map((before, i) => {
              const next = result?.tasks[i];
              const moved = next && dates(next) !== dates(before);
              return (
                <li
                  key={before.line}
                  className={
                    moved || (result && i === selected) ? 'schedule-moved' : ''
                  }
                >
                  <bdi>{name(before)}</bdi>
                  <span dir="ltr">
                    {moved ? (
                      <>
                        <s>{dates(before)}</s> → <strong>{dates(next)}</strong>
                      </>
                    ) : (
                      dates(before)
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <div className="dialog-actions">
        <button className="button" type="button" onClick={onClose}>
          {t('project.cancel')}
        </button>
        {changed && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setFrom(task.from);
              setTo(task.to);
              reset();
            }}
          >
            {t('source.discard')}
          </button>
        )}
        <button
          type="button"
          className="button"
          disabled={!changed || busy}
          onClick={review}
        >
          {t('templates.preview')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!result || !!error || busy || result.text === source}
          onClick={submit}
        >
          {t('diagram.apply')}
        </button>
      </div>
    </Dialog>
  );
}
