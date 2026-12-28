import {type Page, expect} from '@playwright/test';

const KEY = 'wisp-hide-amounts';
const SAID_IN = ['aria-label', 'aria-valuetext', 'aria-description', 'title', 'alt'];

const AMOUNT = /[€$£¥]\s?\d|\b[A-Z]{3}\u00a0\d|(?!\b0\.)\b\d+[.,]\d{2}(?![\d%])/;
const ACCOUNT_NUMBER = /\b[A-Z]{2}\d{2}(?: ?[A-Z\d]){11,}/;

export const setAmountsHidden = (page: Page) =>
  page.addInitScript((key) => localStorage.setItem(key, 'on'), KEY);

export const hideAmountsElsewhere = (page: Page) =>
  page.evaluate((key) => {
    localStorage.setItem(key, 'on');
    window.dispatchEvent(new StorageEvent('storage', {key, newValue: 'on'}));
  }, KEY);

const wordsOn = (page: Page) =>
  page.evaluate((attributes) => {
    const words = [document.title];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    while (texts.nextNode()) {
      const element = texts.currentNode as HTMLElement;
      if (['SCRIPT', 'STYLE'].includes(element.tagName)) continue;
      const isLine = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      if (isLine) words.push(element.textContent ?? '');
      for (const name of attributes) words.push(element.getAttribute(name) ?? '');
    }
    return words;
  }, SAID_IN);

export const expectNoAmounts = (page: Page) =>
  expect
    .poll(async () =>
      (await wordsOn(page)).filter((words) => AMOUNT.test(words) || ACCOUNT_NUMBER.test(words)),
    )
    .toEqual([]);
