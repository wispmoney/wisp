import {isWebKit} from './is-webkit';

const SCROLL_ENDS_AFTER = 150;
const SCROLLS_WITHIN = 300;
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];

type Part = {element: HTMLElement; seen: number; laid: number};
type Held = {parts: Part[]; scrollTop: number};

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

const holdsRows = (part: Element) => !part.matches('li') && part.querySelector('li') !== null;

function* partsInView(content: Element, edge: number): Generator<HTMLElement> {
  let cut: HTMLElement | null = null;
  let isFound = false;
  for (const child of content.children) {
    if (!(child instanceof HTMLElement)) continue;
    const {top, bottom, height} = child.getBoundingClientRect();
    if (height > 0 && bottom <= edge) continue;
    const {display, position, overflowAnchor} = getComputedStyle(child);
    const isOutOfFlow = overflowAnchor === 'none' || ['sticky', 'fixed'].includes(position);
    if (display !== 'contents' && (height === 0 || isOutOfFlow || !canBeRead(child))) continue;
    if (height > 0 && top >= edge && !holdsRows(child)) {
      isFound = true;
      yield child;
      continue;
    }
    let isInside = false;
    for (const part of partsInView(child, edge)) {
      isInside = true;
      yield part;
    }
    if (isInside) isFound = true;
    else if (height > 0) cut ??= child;
  }
  if (!isFound && cut) yield cut;
}

function twoNeighbours(parts: Iterable<HTMLElement>) {
  let first: HTMLElement | undefined;
  for (const part of parts) {
    if (!first) first = part;
    else if (!first.closest('li')?.contains(part)) return [first, part];
  }
  return first ? [first] : [];
}

const holds = new Map<HTMLElement, {forget: () => void; look: () => void}>();

function scrolledFrom(target: EventTarget | null) {
  let at = target instanceof Element ? target : null;
  while (at && !(at instanceof HTMLElement && holds.has(at) && at.scrollHeight > at.clientHeight))
    at = at.parentElement;
  return at;
}

export function forgetPlaces() {
  for (const {forget} of holds.values()) forget();
}

export function lookAgain() {
  for (const {look} of holds.values()) look();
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
  let inputAt = -Infinity;
  let timer: number | undefined;

  const look = () => {
    held = null;
    const at = scrollTop();
    if (isReaders || at <= 0) return;
    const edge =
      (scroller ? topOf(scroller) : 0) + (parseFloat(getComputedStyle(root).scrollPaddingTop) || 0);
    const parts = twoNeighbours(partsInView(content, edge)).map((element) => ({
      element,
      seen: inContent(element),
      laid: laidTop(element, scroller),
    }));
    if (parts.length > 0) held = {parts, scrollTop: at};
  };
  const correct = () => {
    if (isReaders) return;
    if (!held || held.scrollTop !== scrollTop()) return look();
    const isShown = held.parts.every(({element}) => element.getClientRects().length > 0);
    const [laid, nextLaid = laid] = held.parts.map(
      (part) => laidTop(part.element, scroller) - part.laid,
    );
    if (!isShown || Math.abs(nextLaid! - laid!) >= 2) return look();
    if (laid === 0) return;
    const seen = inContent(held.parts[0]!.element) - held.parts[0]!.seen;
    target.scrollBy({top: Math.abs(seen - laid!) < 2 ? seen : laid!, behavior: 'instant'});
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
    if (isReaders || isPressed || performance.now() - inputAt < SCROLLS_WITHIN) readerScrolls();
    else look();
  };
  const onScrollInput = ({target: over}: Event) => {
    inputAt = performance.now();
    if (scrolledFrom(over) === root) readerScrolls();
  };
  const onTouch = (event: TouchEvent) => {
    isTouched = event.touches.length > 0;
    onScrollInput(event);
    if (isReaders && !isTouched) readerScrolls();
  };
  const onPress = ({type}: PointerEvent) => {
    isPressed = type === 'pointerdown';
    if (isReaders) readerScrolls();
  };
  const onKey = ({key}: KeyboardEvent) => {
    if (SCROLL_KEYS.includes(key)) inputAt = performance.now();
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
  window.addEventListener('wheel', onScrollInput, options);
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
  holds.set(root, hold);
  root.style.setProperty('overflow-anchor', 'none');
  look();

  return () => {
    holds.delete(root);
    root.style.removeProperty('overflow-anchor');
    window.clearTimeout(timer);
    sizes.disconnect();
    changes.disconnect();
    listening.abort();
  };
}
