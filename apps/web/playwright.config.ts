import {defineConfig, devices} from '@playwright/test';
import {loadEnv} from 'vite';

const env = loadEnv('development', process.cwd(), '');
const appUrl = env.VITE_APP_URL ? new URL(env.VITE_APP_URL) : undefined;
// URL drops a scheme's default port, so http://localhost:80 has an empty port.
const previewPort = appUrl ? appUrl.port || (appUrl.protocol === 'https:' ? '443' : '80') : '5173';
const backForwardCacheSpec = 'e2e/navigation/back-forward-cache.spec.ts';
/** Sign-up and confirm, first import, Home, Transactions and Settings › Security, which run axe and also run in Firefox. */
const mainFlowSpecs = [
  'e2e/auth/signup.spec.ts',
  'e2e/home/first-run.spec.ts',
  'e2e/home/home.spec.ts',
  'e2e/home/import-reminders.spec.ts',
  'e2e/banking/notes-and-tags.spec.ts',
  'e2e/settings/two-factor.spec.ts',
];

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
      // Playwright's Firefox build keeps every page out of the back-forward cache, so that spec checks
      // what Back shows, not a restore.
      testMatch: [backForwardCacheSpec, ...mainFlowSpecs],
      use: {...devices['Desktop Firefox']},
      dependencies: ['setup'],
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
