// Download round trips exercise the browser fallback without invoking an OS
// dialog. The picker path and cancellations have separate browser coverage.
import { test as base, type BrowserContext } from '@playwright/test';
export {
  expect,
  type BrowserContext,
  type Page,
  type Locator,
} from '@playwright/test';
export function useProjectDownloads(context: BrowserContext) {
  return context.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: undefined,
      configurable: true,
    });
  });
}
export const test = base.extend({
  context: async ({ context }, use) => {
    await useProjectDownloads(context);
    await use(context);
  },
});
