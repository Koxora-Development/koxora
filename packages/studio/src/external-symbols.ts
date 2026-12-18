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
export const allExternalIcons = externalLibraries.flatMap(
  (id) => externalLibrary[id],
);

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
  icons: readonly ExternalKind[],
  search: string,
) {
  if (!search) return icons;
  const providers = new Set(
    externalLibraries.filter((id) =>
      searchText(locale, libraryName(locale, id)).includes(search),
    ),
  );
  const plain = search.replaceAll(' ', '-');
  return icons.filter((kind) => {
    const provider = externalIconNames.get(kind)!;
    if (providers.has(provider) || kind.includes(plain)) return true;
    const slug = externalIconSlug(kind, provider);
    return (
      Object.hasOwn(locales.en.messages, 'shape.' + slug) &&
      searchText(locale, iconName(locale, slug)).includes(search)
    );
  });
}
