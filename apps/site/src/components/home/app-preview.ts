import type {Preview} from '@/preview/preview-window';

type Press = {x: number; y: number} | 'by keyboard';

const LONGEST_IDLE_WAIT_MS = 2000;
const EDGE_GAP_PX = 8;

const place = document.querySelector<HTMLElement>('[data-app-preview]')!;
const frame = place.querySelector('iframe')!;
const cover = place.querySelector<HTMLElement>('[data-preview-cover]')!;
const label = place.querySelector<HTMLElement>('[data-preview-opening]')!;
const status = place.querySelector<HTMLElement>('[data-preview-status]')!;
const after = place.querySelector<HTMLElement>('[data-preview-after]')!;

const savesData = Boolean(
  (navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData,
);

let opening: Promise<Preview> | undefined;
let press: Press | undefined;
let running: Preview | undefined;

const nextLoad = (target: Window | HTMLIFrameElement) =>
  new Promise<void>((resolve) => target.addEventListener('load', () => resolve(), {once: true}));

async function frameLoaded() {
  const {openPreview, document: inside, location} = frame.contentWindow!;
  if (openPreview) return;
  const loaded = nextLoad(frame);
  const hasFailed = location.href !== 'about:blank' && inside.readyState === 'complete';
  if (hasFailed) location.reload();
  await loaded;
}

async function frameReloaded() {
  if (frame.contentDocument!.readyState !== 'complete') await nextLoad(frame);
  await nextLoad(frame);
}

async function start() {
  await frameLoaded();
  const reloaded = frameReloaded();
  const preview = await Promise.race([frame.contentWindow!.openPreview!(), reloaded]);
  if (!preview) throw new Error('The preview’s page loaded again.');
  running = preview;
  listenInside();
  frame.removeAttribute('tabindex');
  place.dataset.ready = '';
  void reloaded.then(stop);
  return preview;
}

function open() {
  opening ??= start().catch((error: unknown) => {
    opening = undefined;
    throw error;
  });
  return opening;
}

function stop() {
  opening = undefined;
  running = undefined;
  delete place.dataset.ready;
  frame.tabIndex = -1;
  leave();
}

function enter() {
  cover.hidden = true;
}

function leave() {
  press = undefined;
  showOpening(false);
  cover.hidden = false;
  running?.leave();
}

function showOpening(isOpening: boolean) {
  place.toggleAttribute('data-opening', isOpening);
  status.textContent = isOpening ? 'Opening Wisp…' : '';
}

function within(start: number, end: number, size: number, wanted = (start + end) / 2) {
  const room = size / 2 + EDGE_GAP_PX;
  return Math.max(start + room, Math.min(end - room, wanted));
}

function placeOpening(pressed: Press) {
  const {left, top, right, bottom} = frame.getBoundingClientRect();
  const {clientWidth, clientHeight} = document.documentElement;
  const at = pressed === 'by keyboard' ? undefined : {x: left + pressed.x, y: top + pressed.y};
  const x = within(Math.max(left, 0), Math.min(right, clientWidth), label.offsetWidth, at?.x);
  const y = within(Math.max(top, 0), Math.min(bottom, clientHeight), label.offsetHeight, at?.y);
  label.style.left = `${x - left}px`;
  label.style.top = `${y - top}px`;
}

async function pressCover(pressed: Press) {
  const isWaiting = press !== undefined;
  press = pressed;
  placeOpening(pressed);
  if (isWaiting) return;
  showOpening(!('ready' in place.dataset));
  const preview = await open().catch(() => null);
  const asked = press as Press | undefined;
  press = undefined;
  showOpening(false);
  if (!preview || !asked) return;
  enter();
  frame.contentWindow!.focus();
  if (asked === 'by keyboard') preview.focusFirst();
  else preview.press(asked.x, asked.y);
}

function listenInside() {
  const inside = frame.contentWindow!;
  inside.addEventListener('focus', enter, {capture: true});
  inside.addEventListener('keydown', ({key}) => {
    if (key !== 'Escape') return;
    after.focus({preventScroll: true});
    leave();
  });
}

cover.addEventListener('click', ({detail, clientX, clientY}) => {
  const {left, top} = frame.getBoundingClientRect();
  void pressCover(detail === 0 ? 'by keyboard' : {x: clientX - left, y: clientY - top});
});
cover.addEventListener('focus', () => {
  if ('ready' in place.dataset && cover.matches(':focus-visible')) void pressCover('by keyboard');
  else void open().catch(() => undefined);
});
cover.addEventListener('keydown', ({key}) => {
  if (key === 'Escape') leave();
});

for (const gone of ['pointerdown', 'focusin'] as const)
  document.addEventListener(gone, ({target}) => {
    if (target instanceof Node && !place.contains(target)) leave();
  });

if (!savesData)
  void (document.readyState === 'complete' ? Promise.resolve() : nextLoad(window)).then(() => {
    const openQuietly = () => void open().catch(() => undefined);
    if ('requestIdleCallback' in window)
      requestIdleCallback(openQuietly, {timeout: LONGEST_IDLE_WAIT_MS});
    else setTimeout(openQuietly, 200);
  });
