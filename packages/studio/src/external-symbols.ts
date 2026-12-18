import { locales, translate, type MessageKey } from '@koxora/i18n';
import {
  externalIconNames,
  externalIconSlug,
  externalLibraries,
  externalLibrary,
  type ExternalLibrary,
  type ExternalKind,
} from '@koxora/editor-core';
import { searchText } from './search-text';

const names: Record<
  Exclude<ExternalLibrary, 'iconoir-regular' | 'iconoir-solid'>,
  string
> = {
  ion: 'Ionicons',
  eva: 'Eva Icons',
  circum: 'Circum Icons',
  flowbite: 'Flowbite Icons',
  mage: 'Mage Icons',
  mingcute: 'MingCute',
  ri: 'Remix Icon',
  bi: 'Bootstrap Icons',
  feather: 'Feather',
  heroicons: 'Heroicons',
  humbleicons: 'Humbleicons',
  lucide: 'Lucide',
  octicon: 'Octicons',
  ph: 'Phosphor',
  'radix-icons': 'Radix Icons',
};
export function libraryName(locale: string, id: ExternalLibrary) {
  if (id === 'iconoir-regular' || id === 'iconoir-solid') {
    return (
      'Iconoir · ' +
      translate(
        locale,
        id === 'iconoir-regular' ? 'palette.iconOutline' : 'palette.iconSolid',
      )
    );
  }
  return names[id];
}
const allExternalIcons = externalLibraries.flatMap((id) => externalLibrary[id]);

// Prefer the existing localized shape name when the slug is shared. Preserve
// upstream names for the remaining symbols, including brands and variants.
function iconName(locale: string, slug: string) {
  const key = ('shape.' + slug) as MessageKey;
  if (Object.hasOwn(locales.en.messages, key)) return translate(locale, key);
  return slug[0].toUpperCase() + slug.slice(1).replaceAll('-', ' ');
}
export function symbolName(locale: string, kind: string) {
  const provider = externalIconNames.get(kind);
  if (!provider) return translate(locale, ('shape.' + kind) as MessageKey);
  return translate(locale, 'palette.externalIcon', {
    name: iconName(locale, externalIconSlug(kind, provider)),
    library: libraryName(locale, provider),
  });
}

export function searchIcons(
  locale: string,
  search: string,
  library?: ExternalLibrary,
): readonly ExternalKind[] {
  if (!search) return library ? externalLibrary[library] : allExternalIcons;
  // Check repeated words only once per symbol, including large pasted text.
  const terms = [...new Set(search.split(/\s+/))];
  const exact: ExternalKind[] = [];
  const related: ExternalKind[] = [];
  for (const id of library ? [library] : externalLibraries) {
    // Match the provider once per library so a name and a library work in
    // either order without constructing 21,819 localized labels per key.
    const provider = searchText(locale, libraryName(locale, id) + ' ' + id);
    const words = terms.filter((word) => !provider.includes(word));
    const phrase = words.join('-');
    const labelPhrase = words.join(' ');
    for (const kind of externalLibrary[id]) {
      const slug = externalIconSlug(kind, id);
      if (slug === phrase || kind === search) {
        exact.push(kind);
        continue;
      }
      if (!words.length || words.every((word) => slug.includes(word))) {
        related.push(kind);
        continue;
      }
      if (Object.hasOwn(locales.en.messages, 'shape.' + slug)) {
        const label = searchText(locale, iconName(locale, slug));
        const english =
          locale === 'en' ? label : searchText(locale, iconName('en', slug));
        if (
          words.every((word) => label.includes(word) || english.includes(word))
        ) {
          if (label === labelPhrase || english === labelPhrase)
            exact.push(kind);
          else related.push(kind);
        }
      }
    }
  }
  return exact.concat(related);
}
