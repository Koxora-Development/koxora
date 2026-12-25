import { effectivePalette } from './palette-library';
import { AiProvider } from './ai-settings';
import { StorageGate } from './storage-settings';
import './phase25.css';
import './bundled-fonts.css';
import { restoreLocalFonts } from './local-fonts';
import './compact.css';
import './office.css';
import './gui-scale.css';
import './interface-palettes.css';
import './selects.css';
import { useStudioSelects } from './studio-selects';
import './accessibility.css';
import { native } from './native-core';
import { useDesktopUpdateStatus } from './desktop-updates';
import { Projects } from './projects';
import { useEffect, useLayoutEffect, useState } from 'react';
import { locales, translate, type MessageKey } from '@koxora/i18n';
import { Mark } from '@koxora/ui';
import {
  readPreferences,
  savePreferenceChange,
  systemLocale,
  type PaletteChoice,
} from './preferences';
import { paletteVariables } from './interface-colors';
import { languagePacks } from './language-packs';
import { BUNDLED_FONT_KEYS } from '@koxora/project';
import { FONT_FAMILIES } from '@koxora/editor-core';

function webWorkers() {
  if (!import.meta.env.PROD || native) return;
  try {
    return navigator.serviceWorker;
  } catch {
    // Private browsing policies can deny access to the container itself.
    return;
  }
}
const serviceWorker = webWorkers();

// A stylesheet opened before the first service worker takes control can still
// need the network for deferred font requests in WebKit. Load both Latin
// subsets during that initial visit. Controlled pages and desktop stay lazy.
if (serviceWorker && !serviceWorker.controller && document.fonts) {
  void Promise.allSettled(
    BUNDLED_FONT_KEYS.map((key) =>
      document.fonts.load(`16px ${FONT_FAMILIES[key]}`, 'AŁ'),
    ),
  );
}

// Revalidate local dictionaries before resolving a saved language preference.
languagePacks.restore();
void restoreLocalFonts();

function preferredLanguage() {
  return systemLocale(
    navigator.languages?.length ? navigator.languages : [navigator.language],
  );
}
export function Studio() {
  useStudioSelects();
  useEffect(() => {
    const contextMenu = (event: MouseEvent) => {
      // Keep native text editing actions; navigation menus have no role in the workbench.
      const target = event.target instanceof Element ? event.target : null;
      const input = target?.closest('input');
      const editableInput =
        input instanceof HTMLInputElement &&
        !input.disabled &&
        !input.readOnly &&
        [
          'text',
          'search',
          'email',
          'url',
          'tel',
          'password',
          'number',
        ].includes(input.type);
      const textarea = target?.closest('textarea');
      const editableTextarea =
        textarea instanceof HTMLTextAreaElement &&
        !textarea.disabled &&
        !textarea.readOnly;
      if (
        !editableInput &&
        !editableTextarea &&
        !(target instanceof HTMLElement && target.isContentEditable)
      )
        event.preventDefault();
    };
    document.addEventListener('contextmenu', contextMenu, true);
    return () => document.removeEventListener('contextmenu', contextMenu, true);
  }, []);
  const [preferences, setPreferences] = useState(() =>
    readPreferences({ getItem: (key) => localStorage.getItem(key) }),
  );
  // The live preview never enters a preference write for another control.
  const [previewPalette, setPreviewPalette] = useState<PaletteChoice | null>(
    null,
  );
  const [storageFailed, setStorageFailed] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const [systemLanguage, setSystemLanguage] = useState(preferredLanguage);
  const [systemDark, setSystemDark] = useState(
    () => matchMedia('(prefers-color-scheme: dark)').matches,
  );
  const locale =
    preferences.locale === 'system' ? systemLanguage : preferences.locale;
  const theme =
    preferences.theme === 'system'
      ? systemDark
        ? 'dark'
        : 'light'
      : preferences.theme;
  const t = (key: MessageKey) => translate(locale, key);
  const updateStatus = useDesktopUpdateStatus(native?.invoke);
  const version = translate(
    locale,
    import.meta.env.KOXORA_TEST_BUILD ? 'office.testVersion' : 'office.version',
    { version: updateStatus?.version ?? import.meta.env.KOXORA_VERSION },
  );
  useLayoutEffect(() => {
    document.documentElement.style.setProperty(
      '--ui-scale',
      String(preferences.guiScale / 100),
    );
    document.documentElement.dataset.uiScale = String(preferences.guiScale);
    document.documentElement.dataset.accessibility = String(
      preferences.accessibility,
    );
    document.documentElement.lang = locale;
    document.documentElement.dir = locales[locale].direction;
    document.documentElement.dataset.theme = theme;
    const design = previewPalette ?? preferences;
    document.body.dataset.palette = design.palette;
    const personal = effectivePalette(design);
    const dark = theme === 'dark';
    const variables = paletteVariables(design.palette, personal, dark);
    document.body.toggleAttribute('data-tuned', Boolean(personal));
    document.body.toggleAttribute(
      'data-grid-tuned',
      Boolean((dark ? personal?.dark : personal?.light)?.grid),
    );
    document.body.toggleAttribute(
      'data-rounded',
      personal?.radius !== undefined,
    );
    for (const [name, color] of Object.entries(variables))
      document.body.style.setProperty(name, color);
    document.title = translate(locale, 'app.title', { version });
    return () => {
      for (const name of Object.keys(variables))
        document.body.style.removeProperty(name);
    };
  }, [preferences, locale, theme, previewPalette, version]);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const updateTheme = () => setSystemDark(media.matches);
    const updateLanguage = () => setSystemLanguage(preferredLanguage());
    media.addEventListener('change', updateTheme);
    window.addEventListener('languagechange', updateLanguage);
    const resize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', resize);

    return () => {
      window.removeEventListener('resize', resize);
      media.removeEventListener('change', updateTheme);
      window.removeEventListener('languagechange', updateLanguage);
    };
  }, []);
  function updatePreferences(change: Partial<typeof preferences>) {
    setPreferences((current) => ({ ...current, ...change }));
    setStorageFailed(
      !savePreferenceChange(
        {
          getItem: (key) => localStorage.getItem(key),
          setItem: (key, value) => localStorage.setItem(key, value),
        },
        preferences,
        change,
      ),
    );
  }
  return (
    <div
      className="studio-shell"
      data-accessibility={preferences.accessibility}
      data-ui-narrow={viewportWidth < (1000 * preferences.guiScale) / 100}
      data-ui-small={viewportWidth < (650 * preferences.guiScale) / 100}
    >
      <a className="skip-link" href="#workspace">
        {t('app.skip')}
      </a>
      <header className="app-header">
        <a className="brand" href="#workspace">
          <Mark />
          <span>{t('app.name')}</span>
          <span className="brand-divider" />
          <small>{t('app.subtitle')}</small>
        </a>
        <span className="office-window-caption">{t('office.windowTitle')}</span>
        <span className="studio-version">{version}</span>
      </header>
      {storageFailed && (
        <div className="notification error" role="alert">
          {t('storage.unavailable')}
        </div>
      )}
      <StorageGate
        locale={locale}
        localePreference={preferences.locale}
        onLocale={(locale) => updatePreferences({ locale })}
      >
        <AiProvider>
          <Projects
            serviceWorker={serviceWorker}
            locale={locale}
            localePreference={preferences.locale}
            theme={preferences.theme}
            palette={{
              saved: preferences,
              dark: theme === 'dark',
              preview: previewPalette,
              onPreview: setPreviewPalette,
              onApply: (choice) => {
                updatePreferences(choice);
                setPreviewPalette(null);
              },
              storageFailed,
            }}
            guiScale={preferences.guiScale}
            accessibility={preferences.accessibility}
            updateStatus={updateStatus}
            checkForUpdatesOnStartup={preferences.checkForUpdatesOnStartup}
            onGuiScale={(guiScale) => updatePreferences({ guiScale })}
            onAccessibility={(accessibility) =>
              updatePreferences({ accessibility })
            }
            onCheckForUpdatesOnStartup={(checkForUpdatesOnStartup) =>
              updatePreferences({ checkForUpdatesOnStartup })
            }
            onLocale={(locale) => updatePreferences({ locale })}
            onTheme={(theme) => updatePreferences({ theme })}
          />
        </AiProvider>
      </StorageGate>
    </div>
  );
}
