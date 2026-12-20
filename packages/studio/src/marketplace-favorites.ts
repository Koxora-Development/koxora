import { useEffect, useState } from 'react';
import type { Offer } from './marketplace';

// A separate key per entry avoids overwriting unrelated changes in other
// windows. A saved title is display-only, never a download or a trust signal.
const prefix = 'koxora.marketplace.favorite.v1.';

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
      )
        values.set(id, title);
    }
  } catch {
    // Browsers may disable storage. Report an error if the user tries to save.
  }
  return values;
}
export function useFavorites() {
  const [values, setValues] = useState(snapshot);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(prefix))
        setValues(snapshot());
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  function toggle(id: string, title: string) {
    try {
      if (values.has(id)) localStorage.removeItem(prefix + id);
      else localStorage.setItem(prefix + id, title);
      setValues(snapshot());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return { values, toggle, failed };
}
