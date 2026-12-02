import AxeBuilder from '@axe-core/playwright';
import type {Page} from '@playwright/test';

import {expect, test} from '../fixtures';
import {animationsSettled} from './layout';

/** WCAG 2.2 AA, the level the main flows meet, and the levels below it. */
const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const FAILING_IMPACTS = new Set(['serious', 'critical']);

/**
 * Runs axe on the page as it is now and fails on any serious or critical WCAG 2.2 AA finding, naming each rule and the
 * elements it found. Waits for animations first, so a fading overlay is not read as low contrast.
 */
export async function expectAccessible(page: Page) {
  await animationsSettled(page.locator('body'));
  const started = Date.now();
  const {violations} = await new AxeBuilder({page}).withTags(WCAG_AA).analyze();
  // A scan takes 0.5 to 2 seconds, more in Firefox; the flow keeps its own time budget.
  test.info().setTimeout(test.info().timeout + Date.now() - started);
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
