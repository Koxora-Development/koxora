import { useContext, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { NavigationContext } from './navigation-context';
import { localNames, type ProjectAccess } from './ai-project-scope';

// A grant names a specific set of projects. A later import or a restored
// project must never silently expand it. Only page aliases go to the server.
export function AccessPicker({
  locale,
  busy,
  onGrant,
  destination,
}: {
  locale: string;
  busy: boolean;
  onGrant: (access: ProjectAccess) => void;
  destination: string;
}) {
  const navigation = useContext(NavigationContext);
  const [mode, setMode] = useState<ProjectAccess['mode'] | 'manual'>('manual');
  const [selected, setSelected] = useState<string[]>([]);
  if (!navigation?.assistant) return null;
  const active = navigation.assistant.current;
  const names = localNames(navigation.projects, active ? [active] : []);
  const available = navigation.projects
    .filter((item) => item.title !== null)
    .map((item) => item.id);
  if (active && !available.includes(active.manifest.projectId))
    available.unshift(active.manifest.projectId);
  const ids =
    mode === 'current'
      ? active
        ? [active.manifest.projectId]
        : []
      : mode === 'all'
        ? available
        : available.filter((id) => selected.includes(id));
  const t = (key: MessageKey) => translate(locale, key);
  return (
    <div className="ai-access">
      <label>
        {t('ai.access')}
        <select
          aria-label={t('ai.access')}
          value={mode}
          disabled={busy}
          onChange={(event) => {
            setMode(event.target.value as typeof mode);
            setSelected([]);
          }}
        >
          <option value="manual">{t('ai.manualAccess')}</option>
          {active && <option value="current">{t('ai.projectAccess')}</option>}
          <option value="selected">{t('ai.selectedAccess')}</option>
          <option value="all">{t('ai.allAccess')}</option>
        </select>
      </label>
      {mode !== 'manual' && (
        <>
          {mode === 'selected' ? (
            available.map((id) => (
              <label key={id} className="checkbox-label">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={selected.includes(id)}
                  onChange={(event) =>
                    setSelected(
                      event.target.checked
                        ? [...selected, id]
                        : selected.filter((item) => item !== id),
                    )
                  }
                />
                <bdi>{names(id)}</bdi>
              </label>
            ))
          ) : (
            <p>{ids.map((id) => names(id)).join(', ')}</p>
          )}
          <strong dir="ltr">{destination}</strong>
          <p>
            {t(
              mode === 'all'
                ? 'ai.fullAccessHint'
                : mode === 'current'
                  ? 'ai.currentAccessHint'
                  : 'ai.accessHint',
            )}
          </p>
          {ids.length > 16 && <p role="alert">{t('ai.large')}</p>}
          <button
            type="button"
            className="button"
            disabled={
              busy || (!ids.length && mode !== 'all') || ids.length > 16
            }
            onClick={() => onGrant({ mode, ids })}
          >
            {t('ai.grantAccess')}
          </button>
        </>
      )}
    </div>
  );
}
