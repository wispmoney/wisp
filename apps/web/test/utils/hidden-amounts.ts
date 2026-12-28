import {type Page, expect} from '@playwright/test';

const KEY = 'wisp-hide-amounts';
const SAID_IN = ['aria-label', 'aria-valuetext', 'aria-description', 'title', 'alt'];

const AMOUNT = /[€$£¥]\s?\d|\b[A-Z]{3}\u00a0\d|(?!\b0\.)\b\d+[.,]\d{2}(?![\d%])/;
const ACCOUNT_NUMBER = /\b[A-Z]{2}\d{2}(?: ?[A-Z\d]){11,}/;

export const setAmountsHidden = (page: Page) =>
  page.addInitScript((key) => localStorage.setItem(key, 'on'), KEY);

const chooseElsewhere = (page: Page, choice: 'on' | null) =>
  page.evaluate(
    ([key, newValue]) => {
      if (newValue) localStorage.setItem(key, newValue);
      else localStorage.removeItem(key);
      window.dispatchEvent(new StorageEvent('storage', {key, newValue}));
    },
    [KEY, choice] as const,
  );
export const hideAmountsElsewhere = (page: Page) => chooseElsewhere(page, 'on');
export const showAmountsElsewhere = (page: Page) => chooseElsewhere(page, null);

const MASK = '••••';

const wordsOn = (page: Page) =>
  page.evaluate((attributes) => {
    const words = [document.title];
    const spoken: string[] = [];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    while (texts.nextNode()) {
      const element = texts.currentNode as HTMLElement;
      if (['SCRIPT', 'STYLE'].includes(element.tagName)) continue;
      const isLine = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      if (isLine) words.push(element.textContent ?? '');
      for (const name of attributes) spoken.push(element.getAttribute(name) ?? '');
      if (element instanceof HTMLInputElement) words.push(element.value, element.placeholder);
      words.push(element.dataset.total ?? '');
      const now = Number(element.getAttribute('aria-valuenow') ?? 0);
      if (!Number.isInteger(now)) spoken.push(now.toFixed(2));
    }
    return {words, spoken};
  }, SAID_IN);

export const expectNoAmounts = (page: Page) =>
  expect
    .poll(async () => {
      const {words, spoken} = await wordsOn(page);
      return [
        ...[...words, ...spoken].filter((text) => AMOUNT.test(text) || ACCOUNT_NUMBER.test(text)),
        ...spoken.filter((text) => text.includes(MASK)),
      ];
    })
    .toEqual([]);
