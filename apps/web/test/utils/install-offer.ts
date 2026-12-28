import type {Page} from '@playwright/test';

// Chrome: fires its install event shortly after the page loads.
export const offerInstall = (page: Page) =>
  page.addInitScript(() => {
    const prompts: string[] = [];
    (window as unknown as {installPrompts: string[]}).installPrompts = prompts;
    window.addEventListener('load', () => {
      const event = Object.assign(new Event('beforeinstallprompt', {cancelable: true}), {
        prompt: () => {
          prompts.push('prompt');
          return Promise.resolve();
        },
        userChoice: Promise.resolve({outcome: 'accepted'}),
      });
      window.dispatchEvent(event);
    });
  });

export const installPrompts = (page: Page) =>
  page.evaluate(() => (window as unknown as {installPrompts: string[]}).installPrompts);
