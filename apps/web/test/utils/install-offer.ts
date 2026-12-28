import type {Page} from '@playwright/test';

type Offer = {outcome: 'accepted' | 'dismissed'; onLoad: boolean};

function makeOffer({outcome, onLoad}: Offer) {
  const page = window as unknown as {installPrompts?: string[]};
  const prompts = (page.installPrompts ??= []);
  const offer = () =>
    window.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt', {cancelable: true}), {
        prompt: () => {
          prompts.push('prompt');
          return Promise.resolve();
        },
        userChoice: Promise.resolve({outcome}),
      }),
    );
  if (onLoad) window.addEventListener('load', offer);
  else offer();
}

// Chrome: fires its install event shortly after the page loads.
export const offerInstall = (page: Page) =>
  page.addInitScript(makeOffer, {outcome: 'accepted', onLoad: true} satisfies Offer);

export const offerInstallNow = (page: Page, outcome: Offer['outcome']) =>
  page.evaluate(makeOffer, {outcome, onLoad: false});

export const reportInstalled = (page: Page) =>
  page.evaluate(() => void window.dispatchEvent(new Event('appinstalled')));

export const installPrompts = (page: Page) =>
  page.evaluate(() => (window as unknown as {installPrompts?: string[]}).installPrompts ?? []);
