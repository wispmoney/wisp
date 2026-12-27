import {type Page, expect} from '@playwright/test';

import {animationsSettled} from './layout';

const pointers = (page: Page) =>
  page.evaluate(() => {
    const ACTS = [
      'a[href]',
      'button',
      'summary',
      'select',
      'input:is([type=checkbox], [type=radio], [type=file])',
      ...[
        'button',
        'link',
        'tab',
        'switch',
        'checkbox',
        'radio',
        'option',
        'menuitem',
        'menuitemcheckbox',
        'menuitemradio',
      ].map((role) => `[role=${role}]`),
    ].join();
    const TEXT = 'input:not([type=checkbox], [type=radio], [type=file]), textarea, [data-field]';
    const isOff = (control: Element) =>
      control.matches(':disabled, [aria-disabled=true], [aria-busy=true]');
    const labelThatActs = (element: Element) => {
      const label = element.closest('label');
      return label?.control?.matches(ACTS) ? label : null;
    };
    const faults = new Set<string>();
    const seen = {working: new Set<Element>(), off: new Set<Element>()};
    for (const element of document.body.querySelectorAll('*')) {
      if (!element.checkVisibility({visibilityProperty: true, opacityProperty: true})) continue;
      if (element.closest('[role=img], input[aria-hidden=true], select[aria-hidden=true]'))
        continue;
      const {cursor} = getComputedStyle(element);
      const near = element.closest(`${ACTS}, ${TEXT}, [role=slider]`);
      const label = labelThatActs(element);
      const owner = near && (!label || label.contains(near)) ? near : label;
      const control = owner === label ? label?.control : owner;
      const name = () =>
        `${owner!.getAttribute('role') ?? owner!.tagName.toLowerCase()} "${(owner!.getAttribute('aria-label') ?? owner!.textContent ?? '').trim().slice(0, 40)}"`;
      if (!owner || !control) {
        if (cursor === 'pointer') faults.add(`a hand on ${element.outerHTML.slice(0, 120)}`);
        continue;
      }
      const field = !control.matches(ACTS) && control.matches(TEXT);
      const off = isOff(control) || (field && !!control.querySelector(':disabled'));
      const slider = control.matches('[role=slider]');
      let wanted = 'pointer';
      if (slider) wanted = 'crosshair';
      else if (field) wanted = 'text';
      if (!field && !slider) seen[off ? 'off' : 'working'].add(owner);
      const isRight = off ? ['auto', 'default'].includes(cursor) : cursor === wanted;
      if (!isRight) faults.add(`${name()}${off ? ', off' : ''}: ${cursor}`);
    }
    return {faults: [...faults], working: seen.working.size, off: seen.off.size};
  });

export async function expectPointers(page: Page, {working = 1, off = 0} = {}) {
  await animationsSettled(page.locator('body'));
  const found = await pointers(page);
  expect(found.faults).toEqual([]);
  expect(found.working).toBeGreaterThanOrEqual(working);
  expect(found.off).toBeGreaterThanOrEqual(off);
}
