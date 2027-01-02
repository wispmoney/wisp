import {defineConfig, devices} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';

const URL_KEYS = ['VITE_API_URL', 'VITE_APP_URL', 'VITE_EMAIL_UI_URL'] as const;
// apps/web/docs/env-boundaries.md, "Vite values": Playwright runs take the E2E stack's addresses, never a development env file's.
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
// apps/web/docs/env-boundaries.md, "Vite values": a public site that only exists in a test, so no run reaches the real one.
process.env.VITE_SITE_URL ||= 'http://site.example';
const appUrl = new URL(process.env.VITE_APP_URL!);
// https://url.spec.whatwg.org/#concept-url-port: the URL parser drops a scheme's default port, so http://localhost:80 has an empty port.
const previewPort = appUrl.port || (appUrl.protocol === 'https:' ? '443' : '80');
const catalogueUrl = `http://localhost:${Number(previewPort) + 1000}`;
const catalogueSpecs = 'catalogue/**/*.spec.ts';
const backForwardCacheSpec = 'e2e/navigation/back-forward-cache.spec.ts';
const phoneDockSpec = 'e2e/navigation/phone-dock.spec.ts';
const readingPlaceSpec = 'e2e/navigation/reading-place.spec.ts';
const stepButtonsSpec = 'e2e/add-data/step-buttons.spec.ts';
const everyPageSpec = 'e2e/accessibility/every-page.spec.ts';
const mainFlowSpecs = [
  'e2e/auth/signup.spec.ts',
  'e2e/home/first-fetch.spec.ts',
  'e2e/home/first-run.spec.ts',
  'e2e/home/home.spec.ts',
  'e2e/home/import-reminders.spec.ts',
  'e2e/banking/notes-and-tags.spec.ts',
  'e2e/settings/two-factor.spec.ts',
];

export default defineConfig({
  webServer: [
    {
      // docs/ci-and-images.md, "What each job covers": this build skips the typecheck, which CI runs on its own.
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
  testMatch: 'e2e/**/*.spec.ts',
  tsconfig: './tsconfig.app.json',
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
      name: 'catalogue',
      testMatch: catalogueSpecs,
      fullyParallel: true,
      use: {...devices['Desktop Chrome'], baseURL: catalogueUrl},
    },
    {name: 'emails', testMatch: 'emails/**/*.spec.ts', use: {...devices['Desktop Chrome']}},
    {
      name: 'chromium',
      // Chromium: the headless shell never restores pages from the back-forward cache.
      testIgnore: backForwardCacheSpec,
      use: {...devices['Desktop Chrome']},
    },
    {
      name: 'chrome',
      testMatch: backForwardCacheSpec,
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        // Playwright: turns Chrome's back-forward cache off by default.
        launchOptions: {ignoreDefaultArgs: ['--disable-back-forward-cache']},
      },
    },
    {
      name: 'firefox',
      // Playwright: its Firefox build keeps every page out of the back-forward cache.
      testMatch: [
        backForwardCacheSpec,
        phoneDockSpec,
        readingPlaceSpec,
        stepButtonsSpec,
        ...mainFlowSpecs,
      ],
      use: {...devices['Desktop Firefox']},
    },
    {
      // iOS: every browser runs on WebKit.
      name: 'webkit',
      testIgnore: [
        everyPageSpec,
        'e2e/home/offline.spec.ts',
        'e2e/auth/logout-and-sessions.spec.ts',
        'e2e/auth/network-resilience.spec.ts',
        'e2e/banking/offline-retention.spec.ts',
        'e2e/settings/notification-alerts.spec.ts',
      ],
      use: {
        ...devices['Desktop Safari'],
        // Playwright: in WebKit, `page.route` does not see service-worker requests.
        serviceWorkers: 'block',
      },
    },
  ],
});
