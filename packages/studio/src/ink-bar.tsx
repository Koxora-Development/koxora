import { useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { contrastingColor } from '@koxora/editor-core';

const colors = [
  ['black', '#18181b'],
  ['white', '#ffffff'],
  ['red', '#dc2626'],
  ['orange', '#f97316'],
  ['yellow', '#facc15'],
  ['green', '#16a34a'],
  ['teal', '#0d9488'],
  ['blue', '#2563eb'],
  ['purple', '#7c3aed'],
  ['pink', '#db2777'],
] as const;
type Ink = { stroke: string; strokeWidth: number };

/** This palette sets the next stroke, independent of Properties and selection. */
export function InkBar({
  locale,
  ink,
  onChange,
}: {
  locale: string;
  ink: Ink;
  onChange: (value: Ink) => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const original = useRef(ink.stroke);
  const [hex, setHex] = useState<string | null>(null);
  const [size, setSize] = useState<string | null>(null);
  function paint(stroke: string) {
    onChange({ ...ink, stroke });
  }
  function width(strokeWidth: number) {
    if (Number.isInteger(strokeWidth) && strokeWidth >= 1 && strokeWidth <= 32)
      onChange({ ...ink, strokeWidth });
  }
  function previewHex(value: string) {
    setHex(value);
    const digits = value.replace(/^#/, '').toLowerCase();
    // Update on input, before a canvas pointerdown can start an eraser gesture.
    if (/^[0-9a-f]{3}$/.test(digits))
      paint('#' + [...digits].map((c) => c + c).join(''));
    else if (/^[0-9a-f]{6}$/.test(digits)) paint('#' + digits);
    else paint(original.current);
  }
  return (
    <div className="ink-bar" role="group" aria-label={t('ink.next')}>
      <span className="ink-bar-title">{t('ink.next')}</span>
      <div className="ink-swatches">
        {colors.map(([name, color]) => (
          <button
            type="button"
            className="ink-swatch"
            key={color}
            data-ink-color={color}
            aria-label={t(`ink.color.${name}`)}
            aria-pressed={ink.stroke === color}
            title={`${t(`ink.color.${name}`)} · ${color}`}
            onClick={() => paint(color)}
          >
            <span
              style={{ backgroundColor: color, color: contrastingColor(color) }}
            >
              {ink.stroke === color && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  width="14"
                  height="14"
                >
                  <path
                    d="M3 8l3 3 7-7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </span>
          </button>
        ))}
      </div>
      <div className="ink-custom">
        <input
          type="color"
          aria-label={t('ink.custom')}
          title={t('ink.custom')}
          value={ink.stroke}
          onChange={(event) => paint(event.currentTarget.value)}
        />
        <input
          type="text"
          aria-label={t('ink.hex')}
          title={t('ink.hex')}
          value={hex ?? ink.stroke.toUpperCase()}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          onFocus={(event) => {
            original.current = ink.stroke;
            event.currentTarget.select();
          }}
          onChange={(event) => previewHex(event.currentTarget.value)}
          onBlur={() => setHex(null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (event.key === 'Escape') {
              event.stopPropagation();
              paint(original.current);
              setHex(null);
            }
          }}
        />
      </div>
      <div className="ink-width">
        <input
          type="range"
          min={1}
          max={32}
          step={1}
          value={ink.strokeWidth}
          aria-label={t('ink.size')}
          title={t('ink.size')}
          onChange={(event) => width(event.currentTarget.valueAsNumber)}
        />
        <input
          type="number"
          min={1}
          max={32}
          step={1}
          aria-label={t('ink.size')}
          value={size ?? ink.strokeWidth}
          onChange={(event) => {
            setSize(event.currentTarget.value);
            width(event.currentTarget.valueAsNumber);
          }}
          onBlur={() => setSize(null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        <svg
          className="ink-preview"
          viewBox="0 0 84 46"
          aria-hidden="true"
          width="60"
          height="32"
        >
          <path d="M 0 0 H42 V46 H0Z" fill="#ffffff" />
          <path d="M42 0 H84 V46 H42Z" fill="#26263b" />
          <path
            d="M18 29 Q30 10 42 23 T66 17"
            strokeLinecap="round"
            fill="none"
            stroke={ink.stroke}
            strokeWidth={ink.strokeWidth}
          />
        </svg>
      </div>
    </div>
  );
}
