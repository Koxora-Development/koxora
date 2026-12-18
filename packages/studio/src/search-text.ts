// Turkish dotted I needs its mark when applying locale-specific case rules.
export function searchText(locale: string, value: string) {
  return value
    .toLocaleLowerCase(locale)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '');
}
