import {startEarlySessionCheck} from '@/utils/early-session-check';
import {readKnownSizes} from '@/utils/known-sizes';
import {readStorage} from '@/utils/storage';
import {SAVED_DATA_KEY} from '@/utils/storage-keys';
import {textSizeNow} from '@/utils/text-size';

import {type OpeningKind, isOutside, openingKind} from './opening-kind';

type Markup = {shell: string; pages: Record<OpeningKind, string>; tags: string[]};
type Opening = Markup & {
  base: string;
  sessionUrl: string;
  files: string[];
  code: Partial<Record<OpeningKind, number[]>>;
};

const NAV_PLACES: Partial<Record<OpeningKind, number>> = {
  home: 0,
  transactions: 1,
  trends: 2,
  upcoming: 3,
  accounts: 4,
};
const TAB_FILL =
  'absolute inset-0 -z-1 rounded-tab bg-tab-current wide:hidden forced-colors:invisible';

const isWide = () => matchMedia('(width >= 1000px)').matches;
const isDrawable = () => !matchMedia('(width < 1000px) and (height < 300px)').matches;

function preload(files: string[]) {
  for (const file of files) {
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.fetchPriority = 'low';
    link.href = file;
    document.head.append(link);
  }
}

function markCurrent(frame: HTMLElement, kind: OpeningKind) {
  const wide = isWide();
  if (kind === 'settings' || kind === 'section') {
    if (wide) frame.querySelector('[data-part=profile]')!.ariaCurrent = 'page';
    else frame.querySelectorAll('[data-part=nav], .dock-fade').forEach((part) => part.remove());
    return;
  }
  const place = kind === 'accounts' && !wide ? NAV_PLACES.home : NAV_PLACES[kind];
  if (place === undefined) return;
  const tab = frame.querySelectorAll('[data-part=nav] > :not(.dock-surface)')[place];
  const fill = document.createElement('span');
  fill.className = TAB_FILL;
  tab.setAttribute('aria-current', 'page');
  tab.querySelector('svg')!.classList.replace('icon-stroke', 'icon-stroke-current');
  tab.prepend(fill);
}

function keepRooms(frame: HTMLElement) {
  const sizes = readKnownSizes();
  if (sizes['home.windowWidth'] !== innerWidth || sizes['home.textSize'] !== textSizeNow()) {
    frame.querySelectorAll('[data-sized]').forEach((part) => part.remove());
    return;
  }
  for (const room of frame.querySelectorAll<HTMLElement>('[data-room]')) {
    const height = sizes[`home.${room.dataset.room}`];
    if (height > 0) room.style.height = `${height}px`;
  }
}

function placeDays(frame: HTMLElement) {
  const calendar = frame.querySelector<HTMLElement>('[data-days]');
  if (!calendar) return;
  const first = (new Date().getDay() + 6) % 7;
  const end = first + Number(calendar.dataset.days);
  const shown = Math.ceil(end / 7) * 7;
  const day = calendar.firstElementChild!;
  calendar.replaceChildren(
    ...Array.from({length: shown}, (_, index) => {
      const cell = day.cloneNode() as Element;
      cell.classList.toggle('invisible', index < first || index >= end);
      return cell;
    }),
  );
}

function draw(kind: OpeningKind, {shell, pages, tags}: Markup) {
  const whole = (markup: string) =>
    markup.replace(/~(\d+)~/g, (_, index: string) => tags[Number(index)]);
  const root = document.getElementById('root')!;
  const frame = document.createElement('div');
  frame.id = 'opening';
  frame.inert = true;
  frame.ariaHidden = 'true';
  frame.className = 'fixed inset-0 contain-strict';
  if (isOutside(kind)) frame.innerHTML = whole(pages[kind]);
  else {
    frame.innerHTML = whole(shell);
    frame.querySelector('[data-page]')!.innerHTML = whole(pages[kind]);
    markCurrent(frame, kind);
  }
  root.after(frame);
  keepRooms(frame);
  placeDays(frame);

  const watch = new MutationObserver(() => {
    if (root.querySelector('main')) end();
  });
  const endWithoutCode = (event: Event) => {
    if (event instanceof ErrorEvent || event.target instanceof HTMLScriptElement) end();
  };
  const end = () => {
    watch.disconnect();
    removeEventListener('error', endWithoutCode, true);
    frame.remove();
  };
  watch.observe(root, {childList: true, subtree: true});
  addEventListener('error', endWithoutCode, true);
}

export function startOpening({base, sessionUrl, files, code, ...markup}: Opening) {
  startEarlySessionCheck(sessionUrl);
  const kind = openingKind({
    path: `/${location.pathname.slice(base.length)}`,
    hasSearch: location.search !== '',
    hasSavedAccount: readStorage('local', SAVED_DATA_KEY) !== null,
  });
  preload((code[kind] ?? []).map((index) => base + files[index]));
  if (isDrawable()) draw(kind, markup);
}
