import {amountsHaveRoom, calendarWeeks, weekHeight} from '@/components/core/calendar-weeks';
import {WIDEST_STAND_IN, lineFit} from '@/components/core/line-fit';
import {mayHavePayments, rememberedPaymentDays} from '@/features/upcoming/utils/payment-days';
import {daysAfter} from '@/utils/calendar-days';
import {IN_SETUP, readKnownSizes} from '@/utils/known-sizes';
import {TITLE_FONT, hasFont, startFont} from '@/utils/start-font';
import {readStorage} from '@/utils/storage';
import {SAVED_DATA_KEY} from '@/utils/storage-keys';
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

function keepNeeds(frame: HTMLElement, count: number, isRoomKnown: boolean) {
  const needs = frame.querySelector('[data-needs]');
  if (count === 0) needs?.remove();
  if (isRoomKnown) return;
  const row = needs?.querySelector('[data-bone-row]');
  for (let more = 1; more < count; more++) row?.after(row.cloneNode(true));
}

function keepRooms(frame: HTMLElement) {
  const sizes = readKnownSizes();
  const hasSameLayout =
    sizes['home.windowWidth'] === innerWidth && sizes['home.textSize'] === textSizeNow();
  keepNeeds(frame, sizes['home.needs'] ?? 1, hasSameLayout && sizes['home.needsRoom'] > 0);
  if (!hasSameLayout) return;
  for (const room of frame.querySelectorAll<HTMLElement>('[data-room]')) {
    const height = sizes[`home.${room.dataset.room}`];
    if (height > 0) room.style.height = `${height}px`;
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
  const known = rememberedPaymentDays(today);
  const rows = {late: known?.late ?? [], high: known && mayHavePayments(known, to)};
  const isWide = isInWideWindow();
  const {weeks, lowWeeks} = calendarWeeks({rows, to, today, isWide});
  const hasRoom = amountsHaveRoom(
    frame.querySelector('[data-day-room]')!.getBoundingClientRect().width,
    isWide,
  );
  calendar.style.gridTemplateRows = weeks
    .map((week) => weekHeight(lowWeeks.includes(week), hasRoom))
    .join(' ');
  const empty = calendar.firstElementChild!;
  calendar.replaceChildren(
    ...weeks.flat().map((day) => {
      const cell = empty.cloneNode() as Element;
      const isShown = day <= to && (day >= today || rows.late.includes(day));
      cell.classList.toggle('invisible', !isShown);
      return cell;
    }),
  );
}

function placePills(frame: HTMLElement) {
  for (const pill of frame.querySelectorAll<HTMLElement>('[data-tab-pill]')) {
    const {offsetLeft, offsetTop, offsetWidth, offsetHeight} =
      pill.parentElement!.querySelector<HTMLElement>('[role=tab][data-active]')!;
    const sizes = {left: offsetLeft, top: offsetTop, width: offsetWidth, height: offsetHeight};
    for (const [side, size] of Object.entries(sizes))
      pill.style.setProperty(`--active-tab-${side}`, `${size}px`);
    pill.hidden = false;
  }
}

function fitTitle(frame: HTMLElement) {
  const copy = frame.querySelector('[data-line-fit]');
  if (!copy) return;
  const words = copy.nextElementSibling as HTMLElement;
  const fit = () => {
    const {scale, staysOnLine} = lineFit(copy, hasFont(TITLE_FONT) ? 1 : WIDEST_STAND_IN);
    words.style.whiteSpace = staysOnLine ? 'nowrap' : '';
    words.style.fontSize = scale < 1 ? `${scale}em` : '';
  };
  fit();
  new ResizeObserver(fit).observe(copy.children[0]);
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
    markCurrent(frame, tab);
  }
  if (isGuessed) skipTitleFont(frame);
  keepRooms(frame);
  root.after(frame);
  placeDays(frame);
  placePills(frame);
  fitTitle(frame);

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

function startFonts(kind: OpeningKind, isGuessed: boolean) {
  void startFont('Geist Variable');
  if (kind !== 'transactions' && !isOutside(kind)) void startFont('Inter Variable');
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
