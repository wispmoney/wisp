import type {Page} from '@playwright/test';

type Focused = {key: string; name: string; faults: string[]} | null;

type Outlines = {part: string; olderPart: string};

const wispOutlines = (page: Page) =>
  page.evaluate((): Outlines => {
    const probe = document.createElement('span');
    document.body.append(probe);
    const drawnAs = (width: string, colour: string) => {
      probe.style.outline = `${width} solid var(${colour})`;
      const {outlineStyle, outlineWidth, outlineColor} = getComputedStyle(probe);
      return `${outlineStyle} ${outlineWidth} ${outlineColor}`;
    };
    const outlines = {
      part: drawnAs('var(--focus-width)', '--color-action'),
      olderPart: drawnAs('2px', '--color-ring'),
    };
    probe.remove();
    return outlines;
  });

const focused = (page: Page, wisps: Outlines) =>
  page.evaluate(async (outlines): Promise<Focused> => {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body) return null;
    // WebKit: scrolls to a focused control in a later frame.
    let [last, still] = [NaN, 0];
    while (still < 2) {
      await new Promise(requestAnimationFrame);
      const {top} = element.getBoundingClientRect();
      still = top === last ? still + 1 : 0;
      last = top;
    }
    const name = (element.getAttribute('aria-label') ?? element.textContent ?? '').slice(0, 40);

    type Side = 'left' | 'top' | 'right' | 'bottom';
    const SIDES: Side[] = ['left', 'top', 'right', 'bottom'];
    type Ring = {
      owner: HTMLElement;
      pseudo: boolean;
      layer: string;
      width: number;
      corner: number;
      insets: Record<Side, number>;
      drawn: string;
      onOwnColour: boolean;
    };
    const ringOf = (owner: Element, part?: '::before' | '::after'): Ring[] => {
      const style = getComputedStyle(owner, part);
      const width = parseFloat(style.outlineWidth);
      if (style.outlineStyle === 'none' || !width) return [];
      if (part && (style.content === 'none' || style.position !== 'absolute')) return [];
      const reach = width + parseFloat(style.outlineOffset);
      const insets = Object.fromEntries(
        SIDES.map((side) => [side, (part ? parseFloat(style[side]) : 0) - reach]),
      ) as Record<Side, number>;
      const corner = parseFloat(style.borderTopLeftRadius) || 0;
      const isInside = SIDES.every((side) => (part ? parseFloat(style[side]) : 0) >= reach);
      const fills = [style, getComputedStyle(owner)].map(({backgroundColor}) => backgroundColor);
      return [
        {
          owner: owner as HTMLElement,
          pseudo: !!part,
          layer: part ? style.zIndex : 'auto',
          width,
          corner,
          insets,
          drawn: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
          onOwnColour: isInside && fills.includes(style.outlineColor),
        },
      ];
    };
    const scrolls = element.scrollHeight > element.clientHeight + 1 && element.tabIndex === 0;
    const near = [element, ...(scrolls ? [] : element.querySelectorAll('*'))];
    for (let up = element.parentElement, i = 0; up && i < 6; up = up.parentElement, i += 1)
      near.push(up);
    for (const beside of [element.previousElementSibling, element.nextElementSibling])
      if (beside) near.push(beside);
    const rings = near.flatMap((owner) => [
      ...ringOf(owner),
      ...ringOf(owner, '::before'),
      ...ringOf(owner, '::after'),
    ]);

    const isWisps = ({owner, drawn}: Ring) =>
      drawn === outlines[owner.matches('.focus-visible\\:outline-ring') ? 'olderPart' : 'part'];

    const SCROLLBAR = '[class~="group/bar"]';
    const covers = (over: Element) => {
      if (over.closest(SCROLLBAR)) return false;
      if (!over.checkVisibility({opacityProperty: true})) return false;
      const {backgroundColor, backgroundImage} = getComputedStyle(over);
      return backgroundImage !== 'none' || !/(?:, 0|\/ 0)\)$|^transparent$/.test(backgroundColor);
    };

    const hiddenSides = ({owner, pseudo, layer, width, corner, insets}: Ring) => {
      const holdsChildren = !(
        owner instanceof HTMLInputElement || owner instanceof HTMLTextAreaElement
      );
      const host = holdsChildren ? owner : owner.parentElement!;
      const spot = document.createElement('span');
      spot.setAttribute(
        'style',
        `all: initial; position: absolute; pointer-events: auto; z-index: ${layer};`,
      );
      const placed = getComputedStyle(host).position;
      const before = host.style.position;
      if (placed === 'static') host.style.position = 'relative';
      host.append(spot);
      const box = owner.getBoundingClientRect();
      const frame = host.getBoundingClientRect();
      const border = pseudo ? getComputedStyle(owner) : null;
      const edge = (side: Side) =>
        insets[side] + (border ? parseFloat(border.getPropertyValue(`border-${side}-width`)) : 0);
      const [left, top, right, bottom] = [
        box.left + edge('left'),
        box.top + edge('top'),
        box.right - edge('right'),
        box.bottom - edge('bottom'),
      ];
      const scale = frame.width / (host.offsetWidth || frame.width);
      Object.assign(spot.style, {
        left: `${(left - frame.left) / scale - host.clientLeft + host.scrollLeft}px`,
        top: `${(top - frame.top) / scale - host.clientTop + host.scrollTop}px`,
        width: `${(right - left) / scale}px`,
        height: `${(bottom - top) / scale}px`,
      });
      const stroke = Math.min(width / 2, 1);
      const round = Math.min(Math.max(corner, 1), (right - left) / 2 - 1, (bottom - top) / 2 - 1);
      const along = (from: number, to: number) => {
        const [first, last] = [from + round, to - round];
        const steps = Math.max(1, Math.ceil((last - first) / 12));
        return Array.from({length: steps + 1}, (_, i) => first + ((last - first) * i) / steps);
      };
      const points: Record<Side, [number, number][]> = {
        left: along(top, bottom).map((y) => [left + stroke, y]),
        right: along(top, bottom).map((y) => [right - stroke, y]),
        top: along(left, right).map((x) => [x, top + stroke]),
        bottom: along(left, right).map((x) => [x, bottom - stroke]),
      };
      const hidden = ([x, y]: [number, number]) => {
        const stack = document.elementsFromPoint(x, y);
        const depth = stack.indexOf(spot);
        return depth < 0 || stack.slice(0, depth).some((over) => over !== owner && covers(over));
      };
      const sides = SIDES.filter((side) => points[side].some(hidden));
      spot.remove();
      if (placed === 'static') host.style.position = before;
      return sides;
    };

    element.dataset.focusKey ??= String(document.querySelectorAll('[data-focus-key]').length);
    const hidden = [...new Set(rings.flatMap(hiddenSides))];
    const faults = [
      ...hidden.map((side) => `${side} hidden`),
      ...rings.filter((ring) => !isWisps(ring)).map(({drawn}) => `${drawn}, not Wisp's`),
      ...rings.filter(({onOwnColour}) => onOwnColour).map(() => 'on its own colour'),
    ];
    return {
      key: element.dataset.focusKey,
      name,
      faults: rings.length === 0 ? ['no outline'] : faults,
    };
  }, wisps);

export async function outlineFaults(page: Page, stops: number) {
  // Browsers: an element that ignores the pointer is left out of elementsFromPoint.
  const reachable = await page.addStyleTag({content: '* { pointer-events: auto !important; }'});
  const outlines = await wispOutlines(page);
  const everSeen = new Set<string>();
  const faults = new Set<string>();
  for (const key of ['Tab', 'Shift+Tab']) {
    const seen = new Set<string>();
    for (let presses = 0; presses < stops; presses += 1) {
      await page.keyboard.press(key);
      const now = await focused(page, outlines);
      if (!now) {
        if (seen.size > 0) break;
        continue;
      }
      if (seen.has(now.key)) break;
      seen.add(now.key);
      everSeen.add(now.key);
      for (const fault of now.faults) faults.add(`${now.name}: ${fault}`);
    }
  }
  await reachable.evaluate((style) => (style as HTMLElement).remove());
  return {seen: everSeen.size, faults: [...faults]};
}
