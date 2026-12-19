import {
  externalLibraries,
  isDrawing,
  shapeKinds,
  type ExternalLibrary,
} from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
import { searchIcons } from './external-symbols';
import {
  libraryElementKinds,
  type LibraryCategory,
  type LibraryElement,
} from './library-preferences';
import { searchText } from './search-text';

export const elementSearchLimit = 256;
export type ElementFilter = LibraryCategory | ExternalLibrary | 'all';
const builtins = [...shapeKinds, 'freehand' as const].filter(
  (kind) => !isDrawing(kind) && kind !== 'junction',
);

// All views share the same opt-in providers. Only an idle quick strip limits
// the built-in shapes to the user's selection of quick categories.
export function searchElements(
  locale: string,
  query: string,
  filter: ElementFilter,
  enabled: readonly ExternalLibrary[],
  quickCategories?: readonly LibraryCategory[],
): readonly LibraryElement[] {
  const search = searchText(locale, query.trim());
  const provider = externalLibraries.find((id) => id === filter);
  if (provider)
    return enabled.includes(provider)
      ? searchIcons(locale, search, [provider])
      : [];
  const categories =
    filter !== 'all'
      ? [filter as LibraryCategory]
      : search
        ? undefined
        : quickCategories;
  const allowed =
    categories && new Set(categories.flatMap((id) => libraryElementKinds[id]));
  const matches: LibraryElement[] = builtins.filter((kind) => {
    if (allowed && !allowed.has(kind)) return false;
    if (!search) return true;
    const key = ('shape.' + kind) as MessageKey;
    return searchText(
      locale,
      [translate(locale, key), translate('en', key), kind].join(' '),
    ).includes(search);
  });
  return filter === 'all' && enabled.length
    ? matches.concat(searchIcons(locale, search, enabled))
    : matches;
}
