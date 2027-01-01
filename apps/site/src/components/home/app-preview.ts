import type {Preview} from '@/preview/preview-window';

type Press = {x: number; y: number} | 'by keyboard';

const LONGEST_IDLE_WAIT_MS = 2000;

const place = document.querySelector<HTMLElement>('[data-app-preview]')!;
const frame = place.querySelector('iframe')!;
const cover = place.querySelector<HTMLElement>('[data-preview-cover]')!;
const status = place.querySelector<HTMLElement>('[data-preview-status]')!;
const after = place.querySelector<HTMLElement>('[data-preview-after]')!;

const savesData = Boolean(
  (navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData,
);

let opening: Promise<Preview> | undefined;
let press: Press | undefined;

const once = (target: Window | HTMLIFrameElement, isLoaded: () => boolean) =>
  new Promise<void>((resolve) => {
    if (isLoaded()) return resolve();
    target.addEventListener('load', () => resolve(), {once: true});
  });
const frameLoaded = () => once(frame, () => Boolean(frame.contentWindow?.openPreview));

function open() {
  opening ??= frameLoaded()
    .then(() => frame.contentWindow!.openPreview!())
    .then((preview) => {
      listenInside();
      frame.removeAttribute('tabindex');
      place.dataset.ready = '';
      return preview;
    })
    .catch((error: unknown) => {
      opening = undefined;
      throw error;
    });
  return opening;
}

function enter() {
  cover.hidden = true;
}

function leave() {
  press = undefined;
  showOpening(false);
  cover.hidden = false;
}

function showOpening(isOpening: boolean) {
  place.toggleAttribute('data-opening', isOpening);
  status.textContent = isOpening ? 'Opening Wisp…' : '';
}

async function pressCover(pressed: Press) {
  const isWaiting = press !== undefined;
  press = pressed;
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

cover.addEventListener('click', ({detail, offsetX, offsetY}) => {
  void pressCover(detail === 0 ? 'by keyboard' : {x: offsetX, y: offsetY});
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
  void once(window, () => document.readyState === 'complete').then(() => {
    const start = () => void open().catch(() => undefined);
    if ('requestIdleCallback' in window)
      requestIdleCallback(start, {timeout: LONGEST_IDLE_WAIT_MS});
    else setTimeout(start, 200);
  });
