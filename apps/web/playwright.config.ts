import {defineConfig, devices} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';

const URL_KEYS = ['VITE_API_URL', 'VITE_APP_URL', 'VITE_EMAIL_UI_URL'] as const;
// The E2E stack's addresses come from the stack as Compose resolves it (scripts/e2e-compose.sh, which reads the
// shell and .env.development.local), never from a development env file's VITE_* values, which may name a
// development API or inbox the specs would write to. process.env outranks env files, so the preview build and the
// specs' own loadEnv calls read these. A checkout without its own stack uses the default stack's addresses
// without asking Docker, so specs that mock every API call run where Docker isn't installed.
const ownStack =
  existsSync(`${import.meta.dirname}/.env.development.local`) ||
  Object.keys(process.env).some((key) => key.startsWith('WISP_E2E_'));
const DEFAULT_STACK = {
  VITE_API_URL: 'http://localhost:3000',
  VITE_APP_URL: 'http://localhost:5173',
  VITE_EMAIL_UI_URL: 'http://localhost:8025',
};
if (!ownStack) {
  for (const key of URL_KEYS) process.env[key] ||= DEFAULT_STACK[key];
} else if (URL_KEYS.some((key) => !process.env[key])) {
  const stack = JSON.parse(
    execFileSync(`${import.meta.dirname}/scripts/e2e-compose.sh`, ['config', '--format', 'json'], {
      encoding: 'utf8',
    }),
  ) as {
    services: Record<string, {ports: {published: string}[]; environment: Record<string, string>}>;
  };
  const published = (service: string) =>
    `http://localhost:${stack.services[service].ports[0].published}`;
  const resolved = {
    VITE_API_URL: published('api'),
    VITE_APP_URL: stack.services.api.environment.WEB_BASE_URL,
    VITE_EMAIL_UI_URL: published('mailpit'),
  };
  for (const key of URL_KEYS) process.env[key] ||= resolved[key];
}
const appUrl = new URL(process.env.VITE_APP_URL!);
// URL drops a scheme's default port, so http://localhost:80 has an empty port.
const previewPort = appUrl.port || (appUrl.protocol === 'https:' ? '443' : '80');
// The catalogue is served by Vite's development server, never by the production build, on a port of its own next to
// the preview's.
const catalogueUrl = `http://localhost:${Number(previewPort) + 1000}`;
const catalogueSpecs = 'catalogue/**/*.spec.ts';
const backForwardCacheSpec = 'e2e/navigation/back-forward-cache.spec.ts';
const everyPageSpec = 'e2e/accessibility/every-page.spec.ts';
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
  webServer: [
    {
      // No `tsc -b` here: CI's Web build job typechecks, and Vite ignores types.
      command: `npx tsr generate && npx vite build && npx vite preview --port ${previewPort} --strictPort`,
      url: appUrl.href,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npx vite --port ${Number(previewPort) + 1000} --strictPort`,
      url: `${catalogueUrl}/catalogue.html`,
      reuseExistingServer: !process.env.CI,
    },
  ],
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
      name: 'catalogue',
      testMatch: catalogueSpecs,
      use: {...devices['Desktop Chrome'], baseURL: catalogueUrl},
    },
    {
      name: 'chromium',
      // The headless shell never restores pages from the back-forward cache.
      testIgnore: [backForwardCacheSpec, catalogueSpecs],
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
      testIgnore: [
        everyPageSpec,
        catalogueSpecs,
        // Saved-app specs need the service worker, which this project blocks.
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
