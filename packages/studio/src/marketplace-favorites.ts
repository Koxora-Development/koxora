import { useEffect, useState } from 'react';
import type { Offer } from './marketplace';

// A separate key per entry avoids overwriting unrelated changes in other
// windows. A saved title is display-only, never a download or a trust signal.
const prefix = 'koxora.marketplace.favorite.v1.';

// Optional content keys let an installed favorite stay in its section when
// the catalog is unavailable. They never supply publisher or download data.
const contentPrefix = 'koxora.marketplace.favoriteContent.v1.';
export function favoriteId(offer: Offer) {
  return [
    offer.kind,
    offer.publisher.id,
    offer.id,
    ...(offer.kind === 'language' ? [offer.locale] : []),
  ].join('/');
}
function snapshot() {
  const values = new Map<string, string>();
  const content = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const id = key.slice(prefix.length),
        title = localStorage.getItem(key);
      if (
        /^(?:project|appearance|language)\/[a-z][a-z0-9-]{0,39}\/[a-z][a-z0-9-]{0,39}(?:\/[a-zA-Z0-9-]{1,32})?$/.test(
          id,
        ) &&
        title &&
        title.length <= 200 &&
        !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(title)
      ) {
        values.set(id, title);
        const key = localStorage.getItem(contentPrefix + id);
        if (key && key.length <= 2048) content.set(id, key);
      }
    }
  } catch {
    // Browsers may disable storage. Report an error if the user tries to save.
  }
  return { values, content };
}
export function useFavorites() {
  const [{ values, content }, setValues] = useState(snapshot);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(prefix))
        setValues(snapshot());
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  function toggle(id: string, title: string, offer?: Offer) {
    try {
      if (values.has(id)) {
        localStorage.removeItem(prefix + id);
        localStorage.removeItem(contentPrefix + id);
      } else {
        const key =
          offer?.kind === 'language'
            ? offer.sha256
            : offer?.kind === 'appearance'
              ? JSON.stringify(offer.preview)
              : undefined;
        if (key) localStorage.setItem(contentPrefix + id, key);
        localStorage.setItem(prefix + id, title);
      }
      setValues(snapshot());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  function installed(kind: 'appearance' | 'language', key: string | undefined) {
    if (!key) return;
    return [...content].find(
      ([id, value]) => id.startsWith(kind + '/') && value === key,
    )?.[0];
  }
  return { values, toggle, failed, installed };
}
