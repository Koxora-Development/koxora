// Download round trips exercise the browser fallback without invoking an OS
// dialog. The picker path and cancellations have separate browser coverage.
import { test as base } from '@playwright/test';
export {
  expect,
  type BrowserContext,
  type Page,
  type Locator,
} from '@playwright/test';
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'showSaveFilePicker', {
        value: undefined,
        configurable: true,
      });
    });
    await use(context);
  },
});
