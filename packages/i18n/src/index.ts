import { localeMetadata } from './catalog';
import en from './locales/en.json' with { type: 'json' };
import de from './locales/de.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };
import fr from './locales/fr.json' with { type: 'json' };
import it from './locales/it.json' with { type: 'json' };
import nl from './locales/nl.json' with { type: 'json' };
import pl from './locales/pl.json' with { type: 'json' };
import ptBR from './locales/pt-BR.json' with { type: 'json' };
import sv from './locales/sv.json' with { type: 'json' };
import cs from './locales/cs.json' with { type: 'json' };
import tr from './locales/tr.json' with { type: 'json' };
import ro from './locales/ro.json' with { type: 'json' };
import uk from './locales/uk.json' with { type: 'json' };
export type MessageKey = keyof typeof en;
export type Messages = Partial<
  Record<MessageKey | `demo.items.${Intl.LDMLPluralRule}`, string>
>;
export interface LocaleDefinition {
  label: string;
  direction: 'ltr' | 'rtl';
  messages: Messages;
}
type RegisteredLocale = keyof typeof localeMetadata;
const resources = {
  en,
  de,
  es,
  fr,
  it,
  nl,
  pl,
  'pt-BR': ptBR,
  tr,
  sv,
  cs,
  ro,
  uk,
} satisfies Record<RegisteredLocale, Record<MessageKey, string>>;
export const locales: Record<string, LocaleDefinition> = Object.fromEntries(
  (Object.keys(localeMetadata) as RegisteredLocale[]).map((tag) => [
    tag,
    { ...localeMetadata[tag], messages: resources[tag] },
  ]),
);
export const defaultLocale = 'en';

// Match the most specific registered BCP 47 tag first, then its parents.
// A later user preference wins over an unrelated region of the first one.
export function preferredLocale(
  languages: readonly string[],
  registry = locales,
): string {
  for (const language of languages) {
    let candidate: string;
    try {
      candidate = new Intl.Locale(language.trim()).baseName;
    } catch {
      continue;
    }
    while (candidate) {
      if (Object.hasOwn(registry, candidate)) return candidate;
      const separator = candidate.lastIndexOf('-');
      if (separator < 0) break;
      candidate = candidate.slice(0, separator);
    }
  }
  return defaultLocale;
}
export function resolveLocale(value: unknown, registry = locales): string {
  return typeof value === 'string' && Object.hasOwn(registry, value)
    ? value
    : defaultLocale;
}
export function translate(
  locale: string,
  key: MessageKey,
  values: Record<string, string | number> = {},
  registry = locales,
): string {
  const message =
    registry[resolveLocale(locale, registry)]?.messages[key] ?? en[key];
  if (!message) throw new Error(`Missing English translation: ${key}`);
  return message.replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!Object.hasOwn(values, name))
      throw new Error(`Missing interpolation: ${name}`);
    return String(values[name]);
  });
}
export function plural(
  locale: string,
  key: 'demo.items',
  count: number,
  registry = locales,
): string {
  const resolved = resolveLocale(locale, registry);
  const category = new Intl.PluralRules(resolved).select(count);
  const candidate = `${key}.${category}` as MessageKey;
  const resourceKey = Object.hasOwn(registry[resolved].messages, candidate)
    ? candidate
    : (`${key}.other` as MessageKey);
  return translate(
    resolved,
    resourceKey,
    {
      count: new Intl.NumberFormat(resolved).format(count),
    },
    registry,
  );
}
export function formatDate(locale: string, date: Date): string {
  return new Intl.DateTimeFormat(resolveLocale(locale), {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

export {
  readTranslationPack,
  createAddonCatalog,
  packByteLimit,
  type TranslationPack,
} from './packs';
