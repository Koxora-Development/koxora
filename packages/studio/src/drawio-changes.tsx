import { useMemo, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import type { DrawioReport, Scene } from '@koxora/editor-core';
import { Icon } from '@koxora/ui';
import { filterReviewRows, reviewRows } from './drawio-review';
import type { PreviewHighlight } from './diagram-live-preview';

// Bound the number of tab stops on imports with hundreds of changed cells.
const perPage = 20;

export function DrawioChanges({
  locale,
  changes,
  scene,
  selected,
  select,
}: {
  locale: string;
  changes: DrawioReport['changes'];
  scene: Scene;
  selected?: string;
  select: (location?: PreviewHighlight) => void;
}) {
  const [query, setQuery] = useState('');
  const [start, setStart] = useState(0);
  const t = (key: MessageKey) => translate(locale, key);
  const rows = useMemo(
    () => reviewRows(changes, scene, locale),
    [changes, scene, locale],
  );
  const matches = useMemo(() => filterReviewRows(rows, query), [rows, query]);
  const shown = matches.slice(start, start + perPage);
  const many = matches.length > perPage;
  const format = new Intl.NumberFormat(locale);
  function move(index: number) {
    setStart(index);
    select();
  }
  return (
    <div className="drawio-changes">
      <label>
        {t('drawio.find')}
        <input
          type="search"
          value={query}
          maxLength={256}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            move(0);
          }}
        />
      </label>
      <div className="drawio-results">
        {many && (
          <button
            type="button"
            className="button"
            disabled={!start}
            aria-label={t('data.previousRows')}
            onClick={() => move(start - perPage)}
          >
            ‹
          </button>
        )}
        <span role="status">
          {matches.length
            ? translate(locale, 'drawio.matches', {
                count: format.format(matches.length),
              })
            : t('drawio.noMatches')}
          {many && (
            <span>
              {' '}
              · {format.format(start + 1)}–{format.format(start + shown.length)}
            </span>
          )}
        </span>
        {many && (
          <button
            type="button"
            className="button"
            disabled={start + perPage >= matches.length}
            aria-label={t('data.nextRows')}
            onClick={() => move(start + perPage)}
          >
            ›
          </button>
        )}
      </div>
      {shown.some((row) => !row.location) && <p>{t('drawio.noPreview')}</p>}
      <ul>
        {shown.map(({ id, label, properties, location, symbol }) => {
          const caption =
            label.length > 100 ? label.slice(0, 100) + '…' : label;
          const cell = (
            <span>
              <bdi>{id}</bdi> · <code>{properties.join(', ')}</code>
            </span>
          );
          return (
            <li key={id}>
              {location ? (
                <button
                  type="button"
                  className="button drawio-locate"
                  aria-pressed={selected === id}
                  title={t('drawio.locate')}
                  aria-label={[
                    t('drawio.locate'),
                    id,
                    caption,
                    symbol,
                    ...properties,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onClick={() => select(selected === id ? undefined : location)}
                >
                  <span>
                    {caption && (
                      <strong>
                        <bdi>{caption}</bdi>
                      </strong>
                    )}
                    {symbol && <span>{symbol} · </span>}
                    {cell}
                  </span>
                  <Icon name="search" />
                </button>
              ) : (
                cell
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
