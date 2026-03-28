import { openBrowser, type HeadlessBrowser } from '@remotion/renderer';
import os from 'node:os';

let browser: HeadlessBrowser | null = null;

export async function ensureBrowser(): Promise<HeadlessBrowser> {
  if (browser) return browser;

  browser = await openBrowser('chrome', {
    chromiumOptions: {
      enableMultiProcessOnLinux: true,
      gl: 'swangle',
    },
  });

  console.log(`[RenderBase] Chrome ready. CPUs: ${os.cpus().length}`);
  return browser;
}

export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close({ silent: true });
    browser = null;
  }
}
