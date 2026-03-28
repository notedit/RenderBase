import { openBrowser } from '@remotion/renderer';
import os from 'node:os';

let browser = null;

/** Get or create the global Chrome instance (reused across renders). */
export async function ensureBrowser() {
  if (browser) return browser;

  browser = await openBrowser('chrome-headless-shell', {
    chromiumOptions: {
      enableMultiProcessOnLinux: true,
      gl: 'swangle',
    },
  });

  console.log(`[RenderBase] Chrome ready. CPUs: ${os.cpus().length}`);
  return browser;
}

/** Close the global Chrome instance. */
export async function closeBrowser() {
  if (browser) {
    await browser.close();
    browser = null;
  }
}
