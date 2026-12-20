import { translate, type MessageKey } from '@koxora/i18n';
import { MAX_FREEHAND_POINTS } from '@koxora/editor-core';
import type { InkTool, PointControls } from './drawing';
import './drawing-tools.css';

const pens = {
  pen: 'M3 19 C7 5 10 5 12 12 S17 21 21 5',
  pressure: 'M2 19 Q7 19 9 10 T18 4 Q11 7 11 15 T2 19 Z M14 13 Q16 17 22 9',
  tilt: 'M3 16 L14 5 L20 9 L9 20 H3 Z M6 13 L12 17 M11 20 H21',
  highlighter: 'M5 14 L15 4 L21 10 L11 20 Z M6 15 L3 18 L6 21 L9 18 M2 22 H20',
  eraser: 'M3 13 L13 3 L21 11 L12 20 H10 Z M7 9 L15 17 M10 20 H22',
  strokeEraser:
    'M2 14 L12 4 L19 11 L10 20 H8 Z M6 10 L14 18 M14 20 Q16 16 18 19 T23 16',
  points:
    'M3 17 L12 6 L21 15 M1 15 H5 V19 H1 Z M10 4 H14 V8 H10 Z M19 13 H23 V17 H19 Z',
} as const;

export function DrawingTools({
  locale,
  active,
  choose,
  writable,
  points,
  select,
}: {
  locale: string;
  active: InkTool | 'select' | null;
  choose: (tool: InkTool) => void;
  writable: boolean;
  points?: PointControls;
  select: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  return (
    <div
      className="drawing-tools"
      role="group"
      aria-label={t('ribbon.drawing')}
    >
      <button
        type="button"
        className="button compact"
        data-ink="select"
        aria-pressed={active === 'select'}
        title={t('diagram.selectHelp')}
        onClick={select}
      >
        <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
          <path
            d="M 7 4 L 25 18 L 17 19 L 13 27 Z"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            strokeLinejoin="round"
          />
        </svg>
        {t('diagram.select')}
      </button>
      {(Object.keys(pens) as InkTool[]).map((tool) => (
        <button
          key={tool}
          type="button"
          className="button compact"
          data-ink={tool}
          disabled={!writable}
          aria-pressed={tool === active}
          onClick={() => choose(tool)}
          title={t(tool === 'pen' ? 'freehand.help' : `ink.${tool}Help`)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d={pens[tool]}
              stroke="currentColor"
              strokeWidth="1.7"
              fill={tool === 'pressure' ? 'currentColor' : 'none'}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {t(tool === 'pen' ? 'shape.freehand' : `ink.${tool}`)}
        </button>
      ))}
      {active === 'points' && points && (
        <div className="ink-point-controls">
          <label>
            <span aria-live="polite">
              {translate(locale, 'ink.point', {
                index: points.index + 1,
                count: points.count,
              })}
            </span>
            <input
              type="range"
              min={0}
              max={points.count - 1}
              value={points.index}
              onChange={(e) => points.pick(e.currentTarget.valueAsNumber)}
            />
          </label>
          <button
            type="button"
            className="button compact"
            disabled={!points.canInsert || points.count >= MAX_FREEHAND_POINTS}
            onClick={points.insert}
          >
            {t('ink.insert')}
          </button>
          <button
            type="button"
            className="button compact"
            disabled={points.count < 2}
            onClick={points.remove}
          >
            {t('ink.remove')}
          </button>
        </div>
      )}
    </div>
  );
}
