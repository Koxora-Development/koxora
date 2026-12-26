import { expect, type Page } from '@playwright/test';

export async function savedDraft(page: Page, text: string) {
  await expect
    .poll(() =>
      page.evaluate(async (text) => {
        return await new Promise<boolean>((resolve, reject) => {
          const open = indexedDB.open('koxora-projects', 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('projects');
            const cursor = tx.objectStore('projects').openCursor();
            let found = false;
            cursor.onsuccess = () => {
              const row = cursor.result;
              if (!row) return;
              if (
                Array.isArray(row.key) &&
                row.key[0] === 'draft-v1' &&
                JSON.parse(row.value).text === text
              )
                found = true;
              row.continue();
            };
            tx.oncomplete = () => {
              db.close();
              resolve(found);
            };
          };
        });
      }, text),
    )
    .toBe(true);
}
