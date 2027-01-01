import {defineConfig, devices} from '@playwright/test';

const served = (port: string | undefined, usual: number) => `http://localhost:${port ?? usual}`;

export default defineConfig({
  testDir: 'test',
  tsconfig: './tsconfig.json',
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', {open: 'never'}]] : 'list',
  use: {...devices['Desktop Chrome'], trace: 'retain-on-failure'},
  projects: [
    {name: 'closed', use: {baseURL: served(process.env.SITE_CLOSED_PORT, 4321)}},
    {
      name: 'open',
      testIgnore: 'preview*.spec.ts',
      use: {baseURL: served(process.env.SITE_OPEN_PORT, 4322)},
    },
    {
      name: 'unlisted',
      testMatch: 'guides.spec.ts',
      use: {baseURL: served(process.env.SITE_UNLISTED_PORT, 4323)},
    },
  ],
});
