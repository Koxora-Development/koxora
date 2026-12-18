import { translate, type MessageKey } from '@koxora/i18n';
import type { useDesktopUpdates } from './desktop-updates';

const flatpakUpdateCommand = 'flatpak update app.koxora.studio';
type Updates = ReturnType<typeof useDesktopUpdates>;

export function DesktopUpdateSettings({
  locale,
  status,
  state,
  checkForUpdatesOnStartup,
  onCheckForUpdatesOnStartup,
  installBlocked,
  onCheck,
  onInstall,
}: {
  locale: string;
  status: NonNullable<Updates['status']>;
  state: Updates['state'];
  checkForUpdatesOnStartup: boolean;
  onCheckForUpdatesOnStartup: (enabled: boolean) => void;
  installBlocked: boolean;
  onCheck: () => void;
  onInstall: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const busy =
    state.phase === 'checking' ||
    state.phase === 'installing' ||
    state.phase === 'restarting';
  const version = 'version' in state ? state.version : undefined;

  return (
    <div className="settings-section">
      <h3>{t('office.settings.updates')}</h3>
      <p className="settings-note">
        {t('updates.currentVersion', { version: status.version })}
      </p>
      {status.mode === 'flatpak' && (
        <>
          <p>{t('updates.flatpak')}</p>
          <code>{flatpakUpdateCommand}</code>
        </>
      )}
      {status.mode === 'apt' && <p>{t('updates.apt')}</p>}
      {status.mode === 'unconfigured' && <p>{t('updates.unconfigured')}</p>}
      {status.mode === 'direct' && (
        <>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={checkForUpdatesOnStartup}
              disabled={
                state.phase === 'installing' || state.phase === 'restarting'
              }
              onChange={(event) =>
                onCheckForUpdatesOnStartup(event.target.checked)
              }
            />
            {t('updates.startup')}
          </label>
          <div className="settings-actions">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={onCheck}
            >
              {t('updates.check')}
            </button>
            {version && (
              <button
                type="button"
                className="button primary"
                disabled={busy || installBlocked}
                onClick={onInstall}
              >
                {t('updates.install')}
              </button>
            )}
          </div>
          {version && (
            <p role="status">{t('updates.available', { version })}</p>
          )}
          {(state.phase === 'checking' ||
            state.phase === 'latest' ||
            state.phase === 'installing' ||
            state.phase === 'restarting') && (
            <p role="status">{t(`updates.${state.phase}`)}</p>
          )}
          {(state.phase === 'checkError' ||
            state.phase === 'saveError' ||
            state.phase === 'installError') && (
            <p role="alert">{t(`updates.${state.phase}`)}</p>
          )}
        </>
      )}
    </div>
  );
}
