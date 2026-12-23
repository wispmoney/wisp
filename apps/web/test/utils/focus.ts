import type {Page} from '@playwright/test';

type Focused = {key: string; name: string; faults: string[]} | null;

const focused = (page: Page) =>
  page.evaluate((): Focused => {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body) return null;
    const name = (element.getAttribute('aria-label') ?? element.textContent ?? '').slice(0, 40);

    type Ring = {owner: Element; inside: boolean; edges: number[]};
    const ringOf = (owner: Element, pseudo?: '::before' | '::after'): Ring[] => {
      const style = getComputedStyle(owner, pseudo);
      const width = parseFloat(style.outlineWidth);
      if (style.outlineStyle === 'none' || !width) return [];
      if (pseudo && (style.content === 'none' || style.position !== 'absolute')) return [];
      const box = owner.getBoundingClientRect();
      const inset = (side: 'Left' | 'Top' | 'Right' | 'Bottom') =>
        pseudo
          ? parseFloat(getComputedStyle(owner)[`border${side}Width`]) +
            parseFloat(style[side.toLowerCase() as 'left'])
          : 0;
      const reach = width + parseFloat(style.outlineOffset);
      return [
        {
          owner,
          inside: !!pseudo,
          edges: [
            box.left + inset('Left') - reach,
            box.top + inset('Top') - reach,
            box.right - inset('Right') + reach,
            box.bottom - inset('Bottom') + reach,
          ],
        },
      ];
    };
    const near = [element, ...element.querySelectorAll('*')];
    for (let up = element.parentElement; up && near.length < 60; up = up.parentElement)
      near.push(up);
    for (const beside of [element.previousElementSibling, element.nextElementSibling])
      if (beside) near.push(beside);
    const rings = near.flatMap((owner) => [
      ...ringOf(owner),
      ...ringOf(owner, '::before'),
      ...ringOf(owner, '::after'),
    ]);

    const cut = ({owner, inside, edges: [left, top, right, bottom]}: Ring) => {
      const areas = [{left: 0, top: 0, right: innerWidth, bottom: innerHeight}];
      for (
        let clip = inside ? owner : owner.parentElement;
        clip && clip !== document.body;
        clip = clip.parentElement
      ) {
        const {overflowX, overflowY, position} = getComputedStyle(clip);
        if (overflowX !== 'visible' || overflowY !== 'visible') {
          const box = clip.getBoundingClientRect();
          const x = box.left + clip.clientLeft;
          const y = box.top + clip.clientTop;
          areas.push({left: x, top: y, right: x + clip.clientWidth, bottom: y + clip.clientHeight});
        }
        if (position === 'fixed') break;
      }
      return areas.some(
        (area) =>
          left < area.left - 0.5 ||
          top < area.top - 0.5 ||
          right > area.right + 0.5 ||
          bottom > area.bottom + 0.5,
      );
    };
    element.dataset.focusKey ??= String(document.querySelectorAll('[data-focus-key]').length);
    const fault = rings.length === 0 ? 'no outline' : 'cut off';
    return {
      key: element.dataset.focusKey,
      name,
      faults: rings.length === 0 || rings.some(cut) ? [fault] : [],
    };
  });

export async function cutOutlines(page: Page, stops: number) {
  const seen = new Set<string>();
  const faults: string[] = [];
  for (let presses = 0; presses < stops; presses += 1) {
    await page.keyboard.press('Tab');
    const now = await focused(page);
    if (!now) continue;
    if (seen.has(now.key)) break;
    seen.add(now.key);
    faults.push(...now.faults.map((fault) => `${now.name}: ${fault}`));
  }
  return {seen: seen.size, faults};
}
