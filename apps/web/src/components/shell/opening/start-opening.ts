import {amountsHaveRoom, calendarWeeks, weekHeight} from '@/components/core/calendar-weeks';
import {WIDEST_STAND_IN, lineFit} from '@/components/core/line-fit';
import {daysAfter} from '@/utils/calendar-days';
import {IN_SETUP, LOW_WEEKS, readKnownSizes} from '@/utils/known-sizes';
import {hasRowCounts} from '@/utils/remembered-counts';
import {TITLE_FONT, hasFont, startFont} from '@/utils/start-font';
import {readStorage} from '@/utils/storage';
import {DEMO_KEY, SAVED_DATA_KEY} from '@/utils/storage-keys';
import {textSizeNow} from '@/utils/text-size';

import {type OpeningKind, isGuess, isOutside, openingKind} from './opening-kind';

type Markup = {shell: string; pages: Record<OpeningKind, string>; tags: string[]};
type Opening = Markup & {
  base: string;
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

const isInWideWindow = () => matchMedia('(width >= 1000px)').matches;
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
  const wide = isInWideWindow();
  if (kind === 'settings' || kind === 'section') {
    if (wide) frame.querySelector('[data-part=settings]')!.ariaCurrent = 'page';
    else frame.querySelectorAll('[data-part=nav], .dock-fade').forEach((part) => part.remove());
    return;
  }
  const place = kind === 'accounts' && !wide ? NAV_PLACES.home : NAV_PLACES[kind];
  if (place === undefined) return;
  const tab = frame.querySelectorAll('[data-part=nav] > :not(.dock-surface)')[place];
  if (!tab) return;
  const fill = document.createElement('span');
  fill.className = TAB_FILL;
  tab.setAttribute('aria-current', 'page');
  tab.querySelector('svg')!.classList.replace('icon-stroke', 'icon-stroke-current');
  tab.prepend(fill);
}

function keepRows(section: Element | null, count: number | undefined) {
  if (count === 0) section?.remove();
  const rows = [...(section?.querySelectorAll('[data-bone-row]') ?? [])];
  const [first] = rows;
  for (let at = rows.length; at < (count ?? 0); at++) first?.after(first.cloneNode(true));
  for (const row of rows.slice(count ?? rows.length)) row.remove();
}

const hasHomeCounts = () =>
  hasRowCounts('home', [
    ...['categories', 'standsOut', 'due', 'latest'],
    ...(isInWideWindow() ? ['accounts'] : []),
  ]);

function keepRooms(frame: HTMLElement, page: OpeningKind) {
  const sizes = readKnownSizes();
  if (!hasHomeCounts()) frame.querySelectorAll('[data-sized]').forEach((part) => part.remove());
  const hasSameLayout =
    sizes[`${page}.windowWidth`] === innerWidth && sizes[`${page}.textSize`] === textSizeNow();
  keepRows(frame.querySelector('[data-mix]'), sizes.accountMix);
  if (sizes.accountShares === 0)
    frame.querySelectorAll('[data-share-bar]').forEach((bar) => bar.parentElement!.remove());
  if (!hasSameLayout) return;
  for (const room of frame.querySelectorAll<HTMLElement>('[data-room]')) {
    const height = sizes[`${page}.${room.dataset.room}`];
    if (height !== undefined && height > 0) room.style.height = `${height}px`;
  }
}

function keepMonthRoom(frame: HTMLElement) {
  const inThisYear = (month: string) =>
    month.replace(/^(\p{L}+) \d{4}$/u, `$1 ${new Date().getFullYear()}`);
  for (const {dataset} of frame.querySelectorAll<HTMLElement>('[data-month-room] *')) {
    if (dataset.label) dataset.label = inThisYear(dataset.label);
    if (dataset.words) dataset.words = inThisYear(dataset.words);
  }
}

function placeDays(frame: HTMLElement) {
  const calendar = frame.querySelector<HTMLElement>('[data-days]');
  if (!calendar) return;
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
  const to = daysAfter(today, Number(calendar.dataset.days) - 1);
  const isWide = isInWideWindow();
  const {weeks} = calendarWeeks({rows: {late: []}, to, today, isWide});
  const lowWeeks = readKnownSizes()[LOW_WEEKS] ?? 0;
  const hasRoom = amountsHaveRoom(
    frame.querySelector('[data-day-room]')!.getBoundingClientRect().width,
    isWide,
  );
  const heights = weeks.map((_, index) => weekHeight(index < lowWeeks, hasRoom));
  calendar.style.height = `calc(${heights.join(' + ')} + ${weeks.length - 1} * var(--spacing-day-gap))`;
  calendar.style.gridAutoRows = '1fr';
  const empty = calendar.firstElementChild!;
  calendar.replaceChildren(
    ...weeks.flat().map((day) => {
      const cell = empty.cloneNode() as Element;
      const isShown = day >= today && day <= to;
      cell.classList.toggle('invisible', !isShown);
      return cell;
    }),
  );
}

function placePills(frame: HTMLElement) {
  for (const pill of frame.querySelectorAll<HTMLElement>('[data-tab-pill]')) {
    const tabs = pill.parentElement!;
    const place = () => {
      const {offsetLeft, offsetTop, offsetWidth, offsetHeight} =
        tabs.querySelector<HTMLElement>('[role=tab][data-active]')!;
      const sizes = {left: offsetLeft, top: offsetTop, width: offsetWidth, height: offsetHeight};
      for (const [side, size] of Object.entries(sizes))
        pill.style.setProperty(`--active-tab-${side}`, `${size}px`);
    };
    place();
    pill.style.transition = 'none';
    pill.hidden = false;
    const watch = new ResizeObserver(place);
    for (const part of [tabs, ...tabs.querySelectorAll('[role=tab]')]) watch.observe(part);
  }
}

function fitTitle(frame: HTMLElement) {
  const copy = frame.querySelector('[data-line-fit]');
  const line = copy?.firstElementChild;
  if (!copy || !line) return;
  const words = copy.nextElementSibling as HTMLElement;
  const fit = () => {
    const {scale, staysOnLine} = lineFit(copy, hasFont(TITLE_FONT) ? 1 : WIDEST_STAND_IN);
    words.style.whiteSpace = staysOnLine ? 'nowrap' : '';
    words.style.fontSize = scale < 1 ? `${scale}em` : '';
  };
  fit();
  new ResizeObserver(fit).observe(line);
}

const skipTitleFont = (frame: HTMLElement) =>
  frame.querySelectorAll('.font-display').forEach(({classList}) => {
    classList.replace('font-display', 'font-display-late');
    classList.add('whitespace-nowrap');
  });

function draw(
  kind: OpeningKind,
  tab: OpeningKind,
  isGuessed: boolean,
  {shell, pages, tags}: Markup,
) {
  const whole = (markup: string) =>
    markup.replace(/~(\d+)~/g, (mark, index: string) => tags[Number(index)] ?? mark);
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
    markCurrent(frame, tab);
  }
  // Safari: draws nothing while code is on its way until a page has 200 letters or a picture with a size of its own.
  frame.insertAdjacentHTML('beforeend', '<svg class="absolute" width="64" height="64"></svg>');
  if (isGuessed) skipTitleFont(frame);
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

  const isInDemo =
    readStorage('local', SAVED_DATA_KEY) !== null && readStorage('local', DEMO_KEY) !== null;
  if (!isInDemo) frame.querySelectorAll('[data-demo-place]').forEach((place) => place.remove());

  try {
    keepRooms(frame, kind);
    keepMonthRoom(frame);
    root.after(frame);
    placeDays(frame);
    placePills(frame);
    fitTitle(frame);
  } catch {
    end();
  }
}

function startFonts(kind: OpeningKind, isGuessed: boolean) {
  void startFont('Geist Variable');
  if (kind === 'home') void startFont('Newsreader Figures');
  if (!isGuessed) void startFont(TITLE_FONT);
}

export function startOpening({base, files, code, ...markup}: Opening) {
  const address = {
    path: `/${location.pathname.slice(base.length)}`,
    hasSavedAccount: readStorage('local', SAVED_DATA_KEY) !== null,
    isInSetup: readKnownSizes()[IN_SETUP] === 1,
  };
  const kind = openingKind({...address, hasSearch: location.search !== ''});
  const tab = openingKind({...address, hasSearch: false});
  const isGuessed = isGuess(address.path, kind);
  if (!isGuessed) preload((code[kind] ?? []).map((index) => base + files[index]));
  if (navigator.serviceWorker?.controller) startFonts(kind, isGuessed);
  if (isDrawable()) draw(kind, tab, isGuessed, markup);
}
