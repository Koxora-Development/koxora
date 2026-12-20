import { useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { native } from './native-core';
import { validId } from './ai-history';
import './ai-models.css';

export type ModelOption = { id: string; contextWindow: number | null };
export function AiModels({
  locale,
  model,
  selected,
  loaded,
  busy,
  onBusy,
  onChange,
}: {
  locale: string;
  model: string;
  selected: string[];
  loaded: ModelOption[] | null;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onChange: (ids: string[]) => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<'ids' | 'regex'>('ids');
  const [draft, setDraft] = useState({ ids: '', regex: '' });
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const ids = loaded?.map((item) => item.id) ?? [];
  const all = [...new Set([...ids, ...added, ...selected])];
  const filtered = all.filter((id) =>
    id.toLowerCase().includes(search.trim().toLowerCase()),
  );
  function apply(next: string[], custom: string[] = []) {
    const unique = [...new Set(next)];
    if (unique.length > 256 || unique.some((id) => !validId(id))) {
      setProblem('ai.modelRange');
      return false;
    }
    setProblem(null);
    if (custom.length)
      setAdded([...new Set([...added, ...custom])].slice(-256));
    onChange(unique);
    return true;
  }
  async function add() {
    if (!native || busy) return;
    const lines = draft[mode]
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.length) return;
    let matches = lines;
    if (mode === 'regex') {
      onBusy(true);
      try {
        matches = await native.invoke<string[]>('ai_filter_models', {
          patterns: lines,
          models: ids,
        });
      } catch {
        setProblem('ai.invalidRegex');
        return;
      } finally {
        onBusy(false);
      }
      if (!matches.length) {
        setProblem('ai.noMatches');
        return;
      }
    }
    if (apply([...selected, ...matches], mode === 'ids' ? matches : [])) {
      setDraft({ ...draft, [mode]: '' });
      setSearch('');
    }
  }
  return (
    <details className="ai-model-list">
      <summary>
        {t('ai.modelList')} <span>{selected.length}</span>
      </summary>
      <div className="ai-model-panel">
        {!!all.length && (
          <>
            <div className="ai-model-tools">
              <input
                type="search"
                aria-label={t('ai.modelSearch')}
                placeholder={t('ai.modelSearch')}
                value={search}
                disabled={busy}
                onChange={(event) => setSearch(event.target.value)}
              />
              <button
                className="button"
                type="button"
                disabled={busy || !filtered.length}
                onClick={() => apply([...selected, ...filtered])}
              >
                {t('ai.selectAll')}
              </button>
              <button
                className="button"
                type="button"
                disabled={busy || !filtered.length}
                onClick={() =>
                  apply(
                    selected.filter(
                      (id) => id === model || !filtered.includes(id),
                    ),
                  )
                }
              >
                {t('ai.selectNone')}
              </button>
            </div>
            <div
              className="ai-model-options"
              role="group"
              aria-label={t('ai.modelList')}
            >
              {filtered.map((id) => (
                <label key={id} className="ai-model-row">
                  <input
                    type="checkbox"
                    checked={selected.includes(id)}
                    disabled={busy || id === model}
                    onChange={(e) =>
                      apply(
                        e.currentTarget.checked
                          ? [...selected, id]
                          : selected.filter((item) => item !== id),
                      )
                    }
                  />
                  <bdi dir="ltr">{id}</bdi>
                  {id === model && <small>{t('ai.activeModel')}</small>}
                </label>
              ))}
            </div>
          </>
        )}
        <div className="ai-model-modes">
          {(['ids', 'regex'] as const).map((item) => (
            <button
              type="button"
              key={item}
              disabled={busy}
              aria-pressed={mode === item}
              onClick={() => {
                setMode(item);
                setProblem(null);
              }}
            >
              {t(item === 'ids' ? 'ai.addModels' : 'ai.regex')}
            </button>
          ))}
        </div>
        <div className="ai-model-add">
          <textarea
            rows={2}
            dir="ltr"
            spellCheck={false}
            autoComplete="off"
            disabled={busy}
            maxLength={mode === 'ids' ? 41472 : 4112}
            placeholder={
              mode === 'ids' ? t('ai.modelLines') : '^qwen.*\n^llama'
            }
            aria-label={t(mode === 'ids' ? 'ai.modelLines' : 'ai.regex')}
            value={draft[mode]}
            onChange={(e) => {
              setDraft({ ...draft, [mode]: e.target.value });
              setProblem(null);
            }}
          />
          <button
            className="button"
            type="button"
            disabled={
              busy || !draft[mode].trim() || (mode === 'regex' && !ids.length)
            }
            onClick={() => void add()}
          >
            {t(mode === 'ids' ? 'ai.addModels' : 'ai.addMatches')}
          </button>
        </div>
        {mode === 'regex' && <p>{t('ai.regexHint')}</p>}
        {problem && (
          <p role="alert" className="source-feedback">
            {t(problem)}
          </p>
        )}
      </div>
    </details>
  );
}
