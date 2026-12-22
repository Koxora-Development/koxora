import { useAi } from './ai-context';
import { AiSettings } from './ai-settings';
import { LayoutSettings } from './layout-settings';
import { type LayoutControl } from './workspace-layout';
import { useId, useState, type ReactNode } from 'react';
import {
  InterfacePalettePicker,
  type PaletteControl,
} from './interface-palette-picker';
import { LanguagePackSettings } from './language-pack-settings';
import { Dialog } from '@koxora/ui';
import { locales, translate, type MessageKey } from '@koxora/i18n';
import type { Invoke } from '@koxora/persistence';
import { AppImageIntegrationPanel } from './appimage-integration';
import { useAppImageIntegration } from './use-appimage-integration';
import {
  guiScales,
  resolveGuiScale,
  type GuiScale,
  type Theme,
} from './preferences';
export function OfficeSettings({
  locale,
  workspace,
  onBusy,
  localePreference,
  theme,
  palette,
  guiScale,
  accessibility,
  onGuiScale,
  onAccessibility,
  onLocale,
  onTheme,
  storage,
  appImageInvoke,
  updates,
  initialCategory,
  blocked,
  busy,
  onClose,
}: {
  locale: string;
  workspace: LayoutControl;
  onBusy: (value: boolean) => void;
  localePreference: string;
  theme: Theme;
  palette: PaletteControl;
  guiScale: GuiScale;
  accessibility: boolean;
  onGuiScale: (scale: GuiScale) => void;
  onAccessibility: (enabled: boolean) => void;
  onLocale: (locale: string) => void;
  onTheme: (theme: Theme) => void;
  storage?: ReactNode;
  appImageInvoke?: Invoke;
  updates?: ReactNode;
  initialCategory: 'general' | 'updates' | 'workspace' | 'ai';
  blocked: boolean;
  busy: boolean;
  onClose: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [requestedCategory, setCategory] = useState<string>(initialCategory);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const integration = useAppImageIntegration(appImageInvoke);
  const scaleHelpId = useId();
  const accessibilityHelpId = useId();
  const percentages = new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  });
  const ai = useAi();
  const categories = [
    'general',
    'appearance',
    'workspace',
    ...(ai ? ['ai'] : []),
    ...(storage ? ['storage'] : []),
    ...(integration ? ['files'] : []),
    ...(updates ? ['updates'] : []),
  ];
  const category = categories.includes(requestedCategory)
    ? requestedCategory
    : 'general';
  const closeAction = (
    <button type="button" className="button" disabled={busy} onClick={onClose}>
      {t('office.close')}
    </button>
  );
  return (
    <Dialog
      className="office-settings-dialog"
      title={t('office.settings')}
      onCancel={() => {
        if (!busy) onClose();
      }}
    >
      <div className="office-settings-layout">
        <nav
          aria-label={t('office.settingsCategories')}
          className="office-settings-categories"
        >
          {categories.map((key) => (
            <button
              type="button"
              key={key}
              aria-current={category === key ? 'page' : undefined}
              disabled={
                busy || (blocked && (key === 'storage' || key === 'files'))
              }
              onClick={() => setCategory(key)}
            >
              {key === 'workspace'
                ? t('nav.workspace')
                : t(`office.settings.${key}` as MessageKey)}
            </button>
          ))}
        </nav>
        <div className="office-settings-content">
          <section
            hidden={category !== 'general'}
            aria-label={t('office.settings.general')}
          >
            <h3>{t('office.settings.general')}</h3>
            <label>
              {t('preferences.language')}
              <select
                aria-label={t('preferences.language')}
                value={localePreference}
                onChange={(event) => onLocale(event.target.value)}
              >
                <option value="system">{t('preferences.system')}</option>
                {Object.entries(locales).map(([key, value]) => (
                  <option
                    key={key}
                    value={key}
                    lang={key}
                    dir={value.direction}
                  >
                    {value.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('preferences.scale')}
              <select
                aria-label={t('preferences.scale')}
                aria-describedby={scaleHelpId}
                value={guiScale}
                onChange={(event) =>
                  onGuiScale(resolveGuiScale(Number(event.target.value)))
                }
              >
                {guiScales.map((scale) => (
                  <option key={scale} value={scale}>
                    {percentages.format(scale / 100)}
                    {scale === 100 ? ` · ${t('preferences.scaleCompact')}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <p id={scaleHelpId} className="settings-note">
              {t('preferences.scaleHelp')}
            </p>
            <label className="accessibility-setting">
              <input
                type="checkbox"
                checked={accessibility}
                aria-describedby={accessibilityHelpId}
                onChange={(event) => onAccessibility(event.target.checked)}
              />
              {t('preferences.accessibility')}
            </label>
            <p id={accessibilityHelpId} className="settings-note">
              {t('preferences.accessibilityHelp')}
            </p>
            <LanguagePackSettings
              locale={locale}
              localePreference={localePreference}
              onLocale={onLocale}
              blocked={busy}
            />
            {blocked && <p role="status">{t('office.applyOrDiscard')}</p>}
          </section>
          {category === 'appearance' && (
            <section aria-label={t('office.settings.appearance')}>
              <h3>{t('office.settings.appearance')}</h3>
              <label>
                {t('preferences.theme')}
                <select
                  aria-label={t('preferences.theme')}
                  value={theme}
                  onChange={(event) => onTheme(event.target.value as Theme)}
                >
                  <option value="system">{t('preferences.system')}</option>
                  <option value="light">{t('theme.light')}</option>
                  <option value="dark">{t('theme.dark')}</option>
                </select>
              </label>
              <InterfacePalettePicker locale={locale} control={palette} />
            </section>
          )}
          <section
            hidden={category !== 'storage'}
            aria-label={t('office.settings.storage')}
          >
            {storage}
          </section>
          {ai && category === 'ai' && (
            <AiSettings
              onEnable={() => {
                if (workspace.layout.chat === 'hidden') {
                  workspace.apply({ ...workspace.layout, chat: 'right' });
                }
              }}
              locale={locale}
              onBusy={onBusy}
              footer={footer}
              closeAction={closeAction}
            />
          )}
          {category === 'workspace' && (
            <LayoutSettings locale={locale} control={workspace} />
          )}
          {integration && (
            <section
              hidden={category !== 'files'}
              aria-label={t('office.settings.files')}
            >
              <AppImageIntegrationPanel
                locale={locale}
                integration={integration}
              />
            </section>
          )}
          {updates && (
            <section
              hidden={category !== 'updates'}
              aria-label={t('office.settings.updates')}
            >
              {updates}
            </section>
          )}
        </div>
      </div>
      <div className="dialog-actions" ref={setFooter}>
        {category !== 'ai' && closeAction}
      </div>
    </Dialog>
  );
}
