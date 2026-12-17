import { InfoDisclosure } from './info-disclosure';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Invoke } from '@koxora/persistence';
import { useAppImageIntegration } from './use-appimage-integration';

export function AppImageIntegration({
  locale,
  invoke,
}: {
  locale: string;
  invoke: Invoke;
}) {
  const integration = useAppImageIntegration(invoke);
  return integration ? (
    <AppImageIntegrationPanel locale={locale} integration={integration} />
  ) : null;
}

export function AppImageIntegrationPanel({
  locale,
  integration,
}: {
  locale: string;
  integration: NonNullable<ReturnType<typeof useAppImageIntegration>>;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const { status, busy, error, change } = integration;
  return (
    <section className="settings-section" aria-label={t('integration.heading')}>
      <h3>{t('integration.heading')}</h3>
      <p>{t('integration.description')}</p>
      <p className="settings-note">
        {t(
          status?.registered
            ? 'integration.registered'
            : 'integration.unregistered',
        )}
      </p>
      {status?.canRegister === false && (
        <p role="status">{t('integration.missing')}</p>
      )}
      <div className="settings-actions">
        <button
          className="button"
          disabled={busy || !status?.available || status.canRegister === false}
          onClick={() => void change('register')}
        >
          {t('integration.register')}
        </button>
        <button
          className="button"
          disabled={busy || !status?.available}
          onClick={() => void change('remove')}
        >
          {t('integration.remove')}
        </button>
      </div>
      {busy && <p role="status">{t('integration.busy')}</p>}
      {error && <p role="alert">{t(error)}</p>}
      {error && !status?.available && (
        <button
          className="button"
          disabled={busy}
          onClick={() => void change('status')}
        >
          {t('integration.retry')}
        </button>
      )}
      {status?.refreshNeeded && <p role="status">{t('integration.refresh')}</p>}
      <InfoDisclosure
        className="settings-help"
        title={t('integration.details')}
      >
        <p>{status?.path}</p>
        <p>{t('integration.help')}</p>
      </InfoDisclosure>
    </section>
  );
}
