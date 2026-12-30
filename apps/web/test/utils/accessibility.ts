import AxeBuilder from '@axe-core/playwright';
import type {Locator, Page} from '@playwright/test';

import {expect, test} from '../fixtures';
import {animationsSettled} from './layout';
import {setToastsPaused} from './toasts';

const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const FAILING_IMPACTS = new Set(['serious', 'critical']);

async function scan(page: Page) {
  await setToastsPaused(page, true);
  try {
    await animationsSettled(page.locator('body'));
    const started = Date.now();
    const {violations} = await new AxeBuilder({page}).withTags(WCAG_AA).analyze();
    return {violations, took: Date.now() - started};
  } finally {
    await setToastsPaused(page, false);
  }
}

export async function recordAnnouncements(status: Locator) {
  const said = await status.evaluateHandle((element) => {
    const lines: string[] = [];
    new MutationObserver(() => {
      const line = element.textContent.replace(/\s+/g, ' ').trim();
      if (line) lines.push(line);
    }).observe(element, {subtree: true, childList: true, characterData: true});
    return lines;
  });
  return () => said.jsonValue();
}

export async function expectAccessible(page: Page) {
  const {violations, took} = await scan(page);
  test.info().setTimeout(test.info().timeout + took);
  const failing = violations
    .filter(({impact}) => impact && FAILING_IMPACTS.has(impact))
    .map(({id, impact, help, nodes}) => ({
      rule: `${id} (${impact}): ${help}`,
      elements: nodes.map(({target, failureSummary}) => ({
        target: target.join(' '),
        failureSummary,
      })),
    }));
  expect(failing, `axe on ${new URL(page.url()).pathname}`).toEqual([]);
}
