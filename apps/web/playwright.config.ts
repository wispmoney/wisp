import {defineConfig, devices} from '@playwright/test';
import {loadEnv} from 'vite';

const env = loadEnv('development', process.cwd(), '');
// The local E2E stack's addresses, unless the environment or `.env.local` names another stack's. Set on
// process.env, so the preview build and the specs' own loadEnv calls read the same values.
for (const [key, value] of Object.entries({
  VITE_API_URL: 'http://localhost:3000',
  VITE_APP_URL: 'http://localhost:5173',
  VITE_EMAIL_UI_URL: 'http://localhost:8025',
})) {
  process.env[key] = env[key] ??= value;
}
const appUrl = new URL(env.VITE_APP_URL);
// URL drops a scheme's default port, so http://localhost:80 has an empty port.
const previewPort = appUrl.port || (appUrl.protocol === 'https:' ? '443' : '80');
const backForwardCacheSpec = 'e2e/navigation/back-forward-cache.spec.ts';

export default defineConfig({
  webServer: {
    command: `npm run build && npx vite preview --port ${previewPort} --strictPort`,
    url: env.VITE_APP_URL,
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
    baseURL: env.VITE_APP_URL,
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
