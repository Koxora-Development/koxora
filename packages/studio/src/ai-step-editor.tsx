import { useId, useLayoutEffect, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Dialog, Icon } from '@koxora/ui';
import {
  MAX_STEPS,
  reviseSteps,
  stepErrors,
  type StepSequence,
} from './ai-steps';

export function StepEditor({
  locale,
  plan,
  draft,
  onApply,
}: {
  locale: string;
  plan: StepSequence;
  draft: string;
  onApply: (next: StepSequence) => void;
}) {
  const [open, setOpen] = useState(false);
  const title = translate(locale, 'ai.editSteps');
  return (
    <>
      <button
        type="button"
        className="button"
        aria-haspopup="dialog"
        disabled={plan.auto}
        onClick={() => setOpen(true)}
      >
        <Icon name="edit" /> {title}
      </button>
      {open && (
        <StepDialog
          locale={locale}
          plan={plan}
          draft={draft}
          close={(next) => {
            setOpen(false);
            if (next) onApply(next);
          }}
        />
      )}
    </>
  );
}

function StepDialog({
  locale,
  plan,
  draft,
  close,
}: {
  locale: string;
  plan: StepSequence;
  draft: string;
  close: (next?: StepSequence) => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const id = useId();
  const fixed = plan.prompts.slice(0, plan.index);
  const [rows, setRows] = useState(() => [
    draft,
    ...plan.prompts.slice(plan.index + 1),
  ]);
  const errors = stepErrors([...fixed, ...rows]).slice(plan.index);
  const count = fixed.length + rows.length;
  const list = useRef<HTMLDivElement>(null);
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focus.current === null) return;
    list.current?.querySelectorAll('textarea')[focus.current]?.focus();
    focus.current = null;
  }, [rows]);

  function change(next: string[], target: number) {
    focus.current = Math.min(target, next.length - 1);
    setRows(next);
  }
  function move(i: number, to: number) {
    const next = [...rows];
    [next[i], next[to]] = [next[to], next[i]];
    change(next, to);
  }

  return (
    <Dialog
      title={t('ai.editSteps')}
      onCancel={() => close()}
      className="ai-step-dialog"
    >
      <div className="ai-step-list" ref={list}>
        <p>{t('ai.editStepsHelp')}</p>
        {fixed.map((text, i) => (
          <div className="ai-step-fixed" key={i}>
            {i + 1}.{' '}
            {plan.manual?.includes(i) ? t('ai.manualStep') + ' · ' : '✓ '}
            <bdi>{text}</bdi>
          </div>
        ))}
        {rows.map((text, i) => {
          const label = translate(locale, 'ai.stepNumber', {
            number: fixed.length + i + 1,
          });
          const field = id + '-' + i;
          const error = errors[i];
          return (
            <div className="ai-step-row" key={i}>
              <div className="ai-step-tools">
                <label htmlFor={field}>{label}</label>
                <span>
                  {(
                    ['tree.moveUp', 'tree.moveDown', 'packs.remove'] as const
                  ).map((action) => {
                    const remove = action === 'packs.remove';
                    const to = action === 'tree.moveUp' ? i - 1 : i + 1;
                    return (
                      <button
                        type="button"
                        className="icon-button"
                        key={action}
                        disabled={
                          remove
                            ? count <= 2 || rows.length === 1
                            : to < 0 || to === rows.length
                        }
                        aria-label={t(action) + ' · ' + label}
                        title={t(action)}
                        onClick={() => {
                          if (remove)
                            change(
                              rows.filter((_, n) => n !== i),
                              i,
                            );
                          else move(i, to);
                        }}
                      >
                        <Icon name={remove ? 'trash' : 'arrow'} />
                      </button>
                    );
                  })}
                </span>
              </div>
              <textarea
                id={field}
                rows={2}
                value={text}
                dir="auto"
                aria-invalid={!!error}
                aria-describedby={error ? field + '-error' : undefined}
                onChange={(event) => {
                  const next = [...rows];
                  next[i] = event.currentTarget.value;
                  setRows(next);
                }}
              />
              {error && (
                <span id={field + '-error'} role="status">
                  {t(error)}
                </span>
              )}
            </div>
          );
        })}
        <button
          type="button"
          className="button"
          disabled={count >= MAX_STEPS}
          onClick={() => change([...rows, ''], rows.length)}
        >
          <Icon name="plus" /> {t('ai.addStep')} ({count}/{MAX_STEPS})
        </button>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => close()}>
          {t('project.cancel')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={errors.some(Boolean)}
          onClick={() => close(reviseSteps(plan, rows))}
        >
          {t('diagram.apply')}
        </button>
      </div>
    </Dialog>
  );
}
