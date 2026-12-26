import type { Offer } from './marketplace';

// A receipt is a local match hint. Only the current validated catalog supplies
// badges, names, source links and download descriptors.
export interface Receipt {
  key: string;
  sha256: string;
  revision: number;
}
export function readReceipt(value: unknown): Receipt | undefined {
  if (!value || typeof value !== 'object') return;
  const { key, sha256, revision } = value as Partial<Receipt>;
  if (
    typeof key !== 'string' ||
    !/^[a-z][a-z0-9-]{0,39}\/[a-z][a-z0-9-]{0,39}\/[a-zA-Z0-9-]{1,32}$/.test(
      key,
    ) ||
    typeof sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(sha256) ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    revision > 999999
  )
    return;
  return { key, sha256, revision };
}

export function receipt(item: Offer): Receipt {
  return {
    key: [
      item.publisher.id,
      item.id,
      item.kind === 'appearance' ? 'und' : item.locale,
    ].join('/'),
    sha256: item.sha256,
    revision: item.release?.revision ?? 0,
  };
}

export function newer(item: Offer, current: Receipt) {
  return (
    item.release &&
    item.release.revision > current.revision &&
    item.sha256 !== current.sha256 &&
    receipt(item).key === current.key
  );
}

export function sourceUrl(item: Offer) {
  if (!item.release) return;
  const directory =
    item.kind === 'language'
      ? 'languages'
      : item.kind === 'appearance'
        ? 'themes'
        : 'templates';
  const path =
    item.publisher.status === 'official'
      ? 'official'
      : 'items/' + directory + '/' + item.id;
  return (
    'https://github.com/Koxora-Development/koxora-marketplace/tree/' +
    item.release.sourceRevision +
    '/' +
    path
  );
}
