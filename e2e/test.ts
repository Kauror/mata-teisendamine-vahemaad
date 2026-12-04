import { expect, test as base } from '@playwright/test';

// WebKit surfaces caught same-origin fetch cancellations (including navigation
// and Next dev hot-update aborts) as page errors, and occasionally reports a
// blank pageerror during a successful navigation. Neither is the app's error.
// Specs that keep their own pageerror list filter with this too (the Eluka demo
// spec did not, and failed its first attempt in WebKit on almost every run).
// Playwright splits WebKit's error text at its first colon, so error.message
// can arrive as just "/localhost:3000/api/offline/ping due to access control
// checks." (the part after "http:/"); error.stack keeps the whole sentence.
// Both spellings are the same cancelled fetch.
const WEBKIT_CANCELLED_FETCH = /^(?:Fetch API cannot load http:\/)?\/localhost:\d+\/\S* due to access control checks\./;

export function isWebKitNavigationNoise(message: string, browserName: string) {
  if (browserName !== 'webkit') return false;
  if (message.trim().length === 0) return true;
  return WEBKIT_CANCELLED_FETCH.test(message.trim());
}

// The suite runs against `next dev`, which compiles each route the first time
// it is requested and tells every open page about it over the HMR socket. A
// page that cannot apply the update reloads itself ("Fast Refresh had to
// perform a full reload" in the server log, dozens of times per CI shard), and
// a reload that lands mid-test cancels whatever the test just started: the
// device switch's window.location.assign('/kirsi') came back as a reload of
// /vale-seade, a click navigation never arrived, a fetch was aborted. Nothing
// in the suite edits source, so the browser does not need HMR at all: the
// socket is answered here and never hears from the server (audit 4.12 #34).
const NEXT_DEV_HMR_SOCKET = /\/_next\/webpack-hmr(?:\?|$)/;

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.routeWebSocket(NEXT_DEV_HMR_SOCKET, () => {
      // Not connected to the server: the page's socket opens and stays silent.
    });
    await use(context);
  },
  page: async ({ page, browserName }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => {
      const message = error.stack ?? error.message;
      if (!isWebKitNavigationNoise(message, browserName)) errors.push(message);
    });
    await use(page);
    expect(errors, 'Uncaught browser page errors').toEqual([]);
  }
});

export { expect, type Page } from '@playwright/test';
