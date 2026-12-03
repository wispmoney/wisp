import {defineConfig, devices} from '@playwright/test';
import {existsSync, readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';

// The E2E stack's addresses come from the ports Compose reads (the shell, then .env.development.local), never
// from a development env file's VITE_* values, which may name a development API or inbox the specs would write
// to. process.env outranks env files, so the preview build and the specs' own loadEnv calls read these.
const stackFile = `${import.meta.dirname}/.env.development.local`;
const env = {
  ...(existsSync(stackFile) ? parseEnv(readFileSync(stackFile, 'utf8')) : {}),
  ...process.env,
};
for (const [key, port, fallback] of [
  ['VITE_API_URL', 'WISP_E2E_API_PORT', '3000'],
  ['VITE_APP_URL', 'WISP_E2E_WEB_PORT', '5173'],
  ['VITE_EMAIL_UI_URL', 'WISP_E2E_MAIL_PORT', '8025'],
]) {
  process.env[key] ||= `http://localhost:${env[port] || fallback}`;
}
const appUrl = new URL(process.env.VITE_APP_URL!);
// URL drops a scheme's default port, so http://localhost:80 has an empty port.
const previewPort = appUrl.port || (appUrl.protocol === 'https:' ? '443' : '80');
const backForwardCacheSpec = 'e2e/navigation/back-forward-cache.spec.ts';

export default defineConfig({
  webServer: {
    command: `npm run build && npx vite preview --port ${previewPort} --strictPort`,
    url: appUrl.href,
    reuseExistingServer: !process.env.CI,
  },
  testDir: './test',
  timeout: 10000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [['list'], ['html', {open: 'never'}]],
  use: {
    baseURL: appUrl.href,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'setup',
      testMatch: 'auth.setup.ts',
    },
    {
      name: 'chromium',
      // The headless shell never restores pages from the back-forward cache.
      testIgnore: backForwardCacheSpec,
      use: {...devices['Desktop Chrome']},
      dependencies: ['setup'],
    },
    {
      name: 'chrome',
      testMatch: backForwardCacheSpec,
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        // Playwright turns Chrome's back-forward cache off by default.
        launchOptions: {ignoreDefaultArgs: ['--disable-back-forward-cache']},
      },
    },
    {
      name: 'firefox',
      // Playwright's Firefox build keeps every page out of the back-forward cache, so this checks
      // what Back shows, not a restore.
      testMatch: backForwardCacheSpec,
      use: {...devices['Desktop Firefox']},
    },
    {
      // Every iPhone browser is WebKit. Specs that set a phone width cover iPhone layouts here.
      name: 'webkit',
      // Saved-app specs need the service worker, which this project blocks.
      testIgnore: [
        'e2e/home/offline.spec.ts',
        'e2e/auth/network-resilience.spec.ts',
        'e2e/banking/offline-retention.spec.ts',
        'e2e/settings/notification-alerts.spec.ts',
      ],
      use: {
        ...devices['Desktop Safari'],
        // WebKit sends service-worker requests past page.route, so mocked responses would leak to the API.
        serviceWorkers: 'block',
      },
      dependencies: ['setup'],
    },
  ],
});
