import {isWebKit} from './is-webkit';

const SCROLL_ENDS_AFTER = 150;
const KEY_SCROLLS_WITHIN = 300;
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];

type Held = {part: HTMLElement; seen: number; laid: number; scrollTop: number};

const topOf = (element: Element) => element.getBoundingClientRect().top;

function laidTop(part: HTMLElement, scroller: HTMLElement | null) {
  let top = 0;
  for (
    let at: Element | null = part;
    at instanceof HTMLElement && at !== scroller;
    at = at.offsetParent
  )
    top += at.offsetTop;
  return top;
}

const canBeRead = (part: Element) =>
  part.textContent.trim() !== '' && part.closest('[aria-hidden=true]') === null;

function partInView(content: Element, edge: number): HTMLElement | null {
  let cut: HTMLElement | null = null;
  for (const child of content.children) {
    if (!(child instanceof HTMLElement)) continue;
    const {top, bottom, height} = child.getBoundingClientRect();
    if (height > 0 && bottom <= edge) continue;
    const {display, position, overflowAnchor} = getComputedStyle(child);
    if (display === 'contents') {
      const inside = partInView(child, edge);
      if (inside) return inside;
    }
    if (height === 0 || overflowAnchor === 'none' || ['sticky', 'fixed'].includes(position))
      continue;
    if (!canBeRead(child)) continue;
    if (top >= edge) return child;
    const inside = partInView(child, edge);
    if (inside) return inside;
    cut ??= child;
  }
  return cut;
}

const holds = new Set<{forget: () => void; look: () => void}>();

export function forgetPlaces() {
  for (const {forget} of holds) forget();
}

export function lookAgain() {
  for (const {look} of holds) look();
}

// Safari: often moves the page when content above the reader changes; other browsers keep the place themselves.
export const sharedScrollersHold = isWebKit;

export function holdPlace(scroller: HTMLElement | null, content: HTMLElement) {
  const target = scroller ?? window;
  const root = scroller ?? document.documentElement;
  const scrollTop = () => scroller?.scrollTop ?? window.scrollY;
  const inContent = (part: HTMLElement) =>
    topOf(part) - (scroller ? topOf(scroller) : 0) + scrollTop();
  let held: Held | null = null;
  let isReaders = false;
  let isPressed = false;
  let isTouched = false;
  let keyAt = -Infinity;
  let timer: number | undefined;

  const look = () => {
    held = null;
    const at = scrollTop();
    if (isReaders || at <= 0) return;
    const edge =
      (scroller ? topOf(scroller) : 0) + (parseFloat(getComputedStyle(root).scrollPaddingTop) || 0);
    const part = partInView(content, edge);
    if (part) held = {part, seen: inContent(part), laid: laidTop(part, scroller), scrollTop: at};
  };
  const correct = () => {
    if (isReaders) return;
    if (!held || held.scrollTop !== scrollTop() || held.part.getClientRects().length === 0)
      return look();
    const laid = laidTop(held.part, scroller) - held.laid;
    if (laid === 0) return;
    const seen = inContent(held.part) - held.seen;
    target.scrollBy({top: Math.abs(seen - laid) < 2 ? seen : laid, behavior: 'instant'});
    look();
  };

  const readerScrolls = () => {
    isReaders = true;
    held = null;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (isPressed || isTouched) return;
      isReaders = false;
      look();
    }, SCROLL_ENDS_AFTER);
  };
  const onScroll = () => {
    if (held?.scrollTop === scrollTop()) return;
    if (isReaders || isPressed || performance.now() - keyAt < KEY_SCROLLS_WITHIN) readerScrolls();
    else look();
  };
  const onTouch = ({touches}: TouchEvent) => {
    isTouched = touches.length > 0;
    readerScrolls();
  };
  const onPress = ({type}: PointerEvent) => {
    isPressed = type === 'pointerdown';
    if (isReaders) readerScrolls();
  };
  const onKey = ({key}: KeyboardEvent) => {
    if (SCROLL_KEYS.includes(key)) keyAt = performance.now();
  };

  const sizes = new ResizeObserver(correct);
  const changes = new MutationObserver((all) => {
    for (const {target: parent, addedNodes} of all)
      if (parent === content)
        for (const node of addedNodes) if (node instanceof Element) sizes.observe(node);
    correct();
  });
  for (const part of [content, ...content.children]) sizes.observe(part);
  changes.observe(content, {childList: true, subtree: true});

  const listening = new AbortController();
  const options = {passive: true, capture: true, signal: listening.signal};
  target.addEventListener('scroll', onScroll, {passive: true, signal: listening.signal});
  window.addEventListener('wheel', readerScrolls, options);
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const)
    window.addEventListener(type, onTouch, options);
  for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const)
    window.addEventListener(type, onPress, options);
  window.addEventListener('keydown', onKey, options);

  const hold = {
    look,
    forget: () => {
      held = null;
    },
  };
  holds.add(hold);
  root.style.setProperty('overflow-anchor', 'none');
  look();

  return () => {
    holds.delete(hold);
    root.style.removeProperty('overflow-anchor');
    window.clearTimeout(timer);
    sizes.disconnect();
    changes.disconnect();
    listening.abort();
  };
}
