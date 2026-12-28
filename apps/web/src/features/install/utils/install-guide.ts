import {type BrowserIdentity, SAFARI, iosVersion, isAppleMobile} from '@/utils/installed-app';

/** A name in braces is drawn as the control people see in their browser. */
export type InstallGuide = {
  steps: string[];
  note?: string;
  elsewhere?: true;
  noNotifications?: true;
};

type IosRelease = 'before 16.4' | 'before 26' | '26' | '27' | 'unknown';

type Row<T> = {is: RegExp; from?: number; shows: T};

const SCROLL_TO_ADD = 'Scroll and tap {Add to Home Screen}.';
const ADD_OR_VIEW_MORE = "Tap {Add to Home Screen}. If it isn't there, tap {View More}.";
const KEEP_WEB_APP = 'Keep {Open as Web App} on and tap Add.';

const IOS_ADD: Record<IosRelease, string[]> = {
  'before 16.4': [SCROLL_TO_ADD, 'Tap Add.'],
  'before 26': [SCROLL_TO_ADD, 'Tap Add.'],
  '26': [ADD_OR_VIEW_MORE, KEEP_WEB_APP],
  '27': [ADD_OR_VIEW_MORE, KEEP_WEB_APP],
  unknown: ["Tap {Add to Home Screen}. If it isn't there, scroll or tap {View More}.", 'Tap Add.'],
};

const IPHONE_SAFARI_SHARE: Record<IosRelease, string> = {
  'before 16.4': 'Tap {Share} in the toolbar.',
  'before 26': 'Tap {Share} in the toolbar.',
  '26': "Tap {Share}. If you don't see it, tap the three dots {•••} beside the address first.",
  '27': "Tap {Share}. If you don't see it, tap the three lines {≡} beside the address first.",
  unknown: "Tap {Share}. If you don't see it, open the menu beside the address first.",
};

const IPAD_SAFARI_SHARE: Record<IosRelease, string> = {
  ...IPHONE_SAFARI_SHARE,
  '26': 'Tap {Share}.',
  '27': 'Tap {Share}.',
  unknown: 'Tap {Share}.',
};

const ONLY_SAFARI =
  'On this iOS version, only Safari can do this. If you use another browser, open this page in Safari.';

const IOS_BROWSERS: Row<{first?: string; share?: string; note?: string}>[] = [
  {is: /CriOS\/|FxiOS\//, shows: {share: 'Tap {Share} beside the address.'}},
  {
    is: /EdgiOS\/|Ddg\/|DuckDuckGo\//,
    shows: {share: "Open the browser's menu and tap {Share}."},
  },
  {
    is: /Brave$|Instagram|FBAN|FBAV|LinkedInApp/,
    shows: {first: 'Open this page in Safari.'},
  },
  {is: SAFARI, shows: {note: 'Opened from another app? Open it in Safari first.'}},
  {
    is: /(?:)/,
    shows: {share: "Tap {Share}. If you don't see it, look in the browser's menu."},
  },
];

const ANDROID_MENU = "Open the browser's menu {⋮}.";
const CHROME = /like Gecko\) Chrome\/(\d+)\S* (?:Mobile )?Safari\/[\d.]+$/;
const ANY_ANDROID_BROWSER = [
  "Open the browser's menu.",
  'Tap {Add to Home screen} or {Install}. It may be under More.',
];

const ANDROID_BROWSERS: Row<InstallGuide>[] = [
  {
    is: /SamsungBrowser\//,
    shows: {
      steps: [],
      note: 'Android may block Wisp when Samsung Internet installs it. Open Wisp in Chrome instead, log in there and install it.',
      elsewhere: true,
      noNotifications: true,
    },
  },
  {
    is: /Firefox\//,
    shows: {
      steps: [ANDROID_MENU, 'Tap {More}.', 'Tap {Add app to Home screen}.'],
      noNotifications: true,
    },
  },
  {is: /Ddg\/|DuckDuckGo\//, shows: {steps: ANY_ANDROID_BROWSER, noNotifications: true}},
  {
    is: CHROME,
    from: 150,
    shows: {steps: [ANDROID_MENU, 'Tap {Install and create shortcut}.', 'Tap Install.']},
  },
  {is: CHROME, shows: {steps: [ANDROID_MENU, 'Tap {Add to Home screen}.', 'Tap Install.']}},
  {is: /(?:)/, shows: {steps: ANY_ANDROID_BROWSER}},
];

function rowFor<T>(rows: Row<T>[], userAgent: string) {
  return rows.find(({is, from}) => {
    const match = is.exec(userAgent);
    return match && (!from || Number(match[1]) >= from);
  })!.shows;
}

function iosRelease(browser: BrowserIdentity): IosRelease {
  const {userAgent} = browser;
  if ((iosVersion(browser) ?? Infinity) < 1604) return 'before 16.4';
  const safari = Number(/Version\/(\d+)/.exec(userAgent)?.[1] ?? 0);
  const [, major = 0, minor = 0] = (/OS (\d+)[_.](\d+)/.exec(userAgent) ?? []).map(Number);
  const newest = Math.max(safari, major);
  if (newest >= 27) return '27';
  if (newest === 26) return '26';
  if (SAFARI.test(userAgent)) return 'before 26';
  // iOS: from 26 on, browsers may keep reporting 18.6 or 18.7.
  return major > 0 && major * 100 + minor < 1806 ? 'before 26' : 'unknown';
}

function iosGuide(browser: BrowserIdentity): InstallGuide {
  const release = iosRelease(browser);
  const safariShare = (
    /iPhone|iPod/.test(browser.userAgent) ? IPHONE_SAFARI_SHARE : IPAD_SAFARI_SHARE
  )[release];
  if (release === 'before 16.4')
    return {steps: [safariShare, ...IOS_ADD[release]], note: ONLY_SAFARI};
  const {first, share = safariShare, note} = rowFor(IOS_BROWSERS, browser.userAgent);
  return {steps: [...(first ? [first] : []), share, ...IOS_ADD[release]], note};
}

/** How this browser adds Wisp to the home screen, or null on a computer. */
export function installGuide(browser: BrowserIdentity = navigator): InstallGuide | null {
  if (isAppleMobile(browser)) return iosGuide(browser);
  if (/Android/.test(browser.userAgent)) return rowFor(ANDROID_BROWSERS, browser.userAgent);
  return null;
}
