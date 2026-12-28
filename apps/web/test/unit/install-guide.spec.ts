import {expect, test} from 'vitest';

import {installGuide} from '../../src/features/install/utils/install-guide';

const iphone = (system: string, rest: string) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS ${system} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
const mac = (rest: string) =>
  `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
const android = (rest: string) =>
  `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ${rest}`;

const IN_TOOLBAR = 'Tap {Share} in the toolbar.';
const BEHIND_DOTS =
  "Tap {Share}. If you don't see it, tap the three dots {•••} beside the address first.";
const BEHIND_LINES =
  "Tap {Share}. If you don't see it, tap the three lines {≡} beside the address first.";
const BEHIND_MENU = "Tap {Share}. If you don't see it, open the menu beside the address first.";
const BESIDE_ADDRESS = 'Tap {Share} beside the address.';
const IN_MENU = "Open the browser's menu and tap {Share}.";
const IN_SAFARI = 'Open this page in Safari.';

const BEFORE_26 = ['Scroll and tap {Add to Home Screen}.', 'Tap {Add}.'];
const FROM_26 = [
  "Tap {Add to Home Screen}. If it isn't there, tap {View More}.",
  'Keep {Open as Web App} on and tap {Add}.',
];
const ANY_RELEASE = [
  "Tap {Add to Home Screen}. If it isn't there, scroll or tap {View More}.",
  'Tap {Add}.',
];

const FROM_ANOTHER_APP = 'Opened from another app? Open it in Safari first.';
const IN_CHROME = 'Open Wisp in Chrome, log in there and install it.';
const NEEDS_CHROME = `Notifications need Wisp installed with Chrome. ${IN_CHROME}`;
const ONLY_SAFARI =
  'On this iOS version, only Safari can do this. If you use another browser, open this page in Safari.';

test.each([
  {
    browser: 'Safari 27 on an iPhone',
    userAgent: iphone('18_7', 'Version/27.0 Mobile/15E148 Safari/604.1'),
    steps: [BEHIND_LINES, ...FROM_26],
    note: FROM_ANOTHER_APP,
  },
  {
    browser: 'Safari 26 on an iPhone that reports iOS 18.6',
    userAgent: iphone('18_6', 'Version/26.0 Mobile/15E148 Safari/604.1'),
    steps: [BEHIND_DOTS, ...FROM_26],
    note: FROM_ANOTHER_APP,
  },
  {
    browser: 'Safari 26 on an iPad that reports a Mac',
    userAgent: mac('Version/26.1 Safari/605.1.15'),
    steps: ['Tap {Share}.', ...FROM_26],
    note: FROM_ANOTHER_APP,
  },
  {
    browser: 'Safari 18.6 on an iPhone',
    userAgent: iphone('18_6', 'Version/18.6 Mobile/15E148 Safari/604.1'),
    steps: [IN_TOOLBAR, ...BEFORE_26],
    note: FROM_ANOTHER_APP,
  },
  {
    browser: 'Safari 16.4 on an iPhone',
    userAgent: iphone('16_4', 'Version/16.4 Mobile/15E148 Safari/604.1'),
    steps: [IN_TOOLBAR, ...BEFORE_26],
    note: FROM_ANOTHER_APP,
  },
  {
    browser: 'Safari 17 on an iPad that reports a Mac',
    userAgent: mac('Version/17.5 Safari/605.1.15'),
    steps: [IN_TOOLBAR, ...BEFORE_26],
    note: FROM_ANOTHER_APP,
  },
  {
    browser: 'Chrome on iOS 26',
    userAgent: iphone('26_1_0', 'CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1'),
    steps: [BESIDE_ADDRESS, ...FROM_26],
  },
  {
    browser: 'Chrome on iOS 17',
    userAgent: iphone('17_5', 'CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1'),
    steps: [BESIDE_ADDRESS, ...BEFORE_26],
  },
  {
    browser: 'Firefox on an iPhone that reports iOS 18.7',
    userAgent: iphone('18_7', 'FxiOS/146.0 Mobile/15E148 Safari/605.1.15'),
    steps: [BESIDE_ADDRESS, ...ANY_RELEASE],
  },
  {
    browser: 'Chrome on an iPad that reports a Mac',
    userAgent: mac('CriOS/143.0.7499.92 Version/11.1.1 Safari/605.1.15'),
    steps: [BESIDE_ADDRESS, ...ANY_RELEASE],
  },
  {
    browser: 'Edge on an iPhone',
    userAgent: iphone('18_7', 'Version/26.0 EdgiOS/143.0.3650.75 Mobile/15E148 Safari/605.1.15'),
    steps: [IN_MENU, ...FROM_26],
  },
  {
    browser: 'DuckDuckGo on an iPhone',
    userAgent: iphone('18_7', 'Version/18.7 Mobile/15E148 Safari/604.1 Ddg/18.7'),
    steps: [IN_MENU, ...ANY_RELEASE],
  },
  {
    browser: 'Brave on an iPhone',
    userAgent: iphone('18_7', 'Version/26.1 Mobile/15E148 Safari/604.1 Brave'),
    steps: [IN_SAFARI, BEHIND_DOTS, ...FROM_26],
  },
  {
    browser: 'Instagram on an iPhone',
    userAgent: iphone('18_7', 'Mobile/15E148 Instagram 408.0.0.31.70 (iPhone15,2; iOS 18_7)'),
    steps: [IN_SAFARI, BEHIND_MENU, ...ANY_RELEASE],
  },
  {
    browser: 'Facebook on an iPhone',
    userAgent: iphone('17_5', 'Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.38.105]'),
    steps: [IN_SAFARI, IN_TOOLBAR, ...BEFORE_26],
  },
  {
    browser: 'LinkedIn on an iPhone',
    userAgent: iphone('17_5', 'Mobile/15E148 [LinkedInApp]/9.29.8962'),
    steps: [IN_SAFARI, IN_TOOLBAR, ...BEFORE_26],
  },
  {
    browser: 'the Google app on an iPhone',
    userAgent: iphone('17_5', 'GSA/319.0.640975917 Mobile/15E148 Safari/604.1'),
    steps: ["Tap {Share}. If you don't see it, look in the browser's menu.", ...BEFORE_26],
  },
  {
    browser: 'Safari before iOS 16.4',
    userAgent: iphone('16_3', 'Version/16.3 Mobile/15E148 Safari/604.1'),
    steps: [IN_TOOLBAR, ...BEFORE_26],
    note: ONLY_SAFARI,
  },
  {
    browser: 'Chrome before iOS 16.4',
    userAgent: iphone('16_3', 'CriOS/120.0.6099.50 Mobile/15E148 Safari/604.1'),
    steps: [IN_TOOLBAR, ...BEFORE_26],
    note: ONLY_SAFARI,
  },
  {
    browser: 'Chrome 150 on Android',
    userAgent: android('Chrome/150.0.0.0 Mobile Safari/537.36'),
    steps: ["Open the browser's menu {⋮}.", 'Tap {Install and create shortcut}.', 'Tap {Install}.'],
  },
  {
    browser: 'Chrome 149 on an Android tablet',
    userAgent: android('Chrome/149.0.0.0 Safari/537.36'),
    steps: ["Open the browser's menu {⋮}.", 'Tap {Add to Home screen}.', 'Tap {Install}.'],
  },
  {
    browser: 'Firefox on Android',
    userAgent: 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
    steps: ["Open the browser's menu {⋮}.", 'Tap {More}.', 'Tap {Add app to Home screen}.'],
    mayBeShortcut: true,
    noNotifications: NEEDS_CHROME,
  },
  {
    browser: 'Samsung Internet',
    userAgent: android('SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36'),
    steps: [],
    note: `Android may block Wisp when Samsung Internet installs it. ${IN_CHROME}`,
    elsewhere: true,
    noNotifications: NEEDS_CHROME,
  },
  {
    browser: 'DuckDuckGo on Android',
    userAgent: android('Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36 DuckDuckGo/5'),
    steps: [
      "Open the browser's menu.",
      'Tap {Add to Home screen} or {Install}. It may be under {More}.',
    ],
    mayBeShortcut: true,
    noNotifications: NEEDS_CHROME,
  },
  {
    browser: 'Edge on Android',
    userAgent: android('Chrome/150.0.0.0 Mobile Safari/537.36 EdgA/150.0.0.0'),
    steps: [
      "Open the browser's menu.",
      'Tap {Add to Home screen} or {Install}. It may be under {More}.',
    ],
    mayBeShortcut: true,
  },
])('$browser', ({browser: _browser, userAgent, ...guide}) => {
  expect(installGuide({userAgent, maxTouchPoints: 5})).toEqual(guide);
});

test.each([
  ['Safari on a Mac', mac('Version/26.1 Safari/605.1.15')],
  [
    'Chrome on Windows',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
  ],
])('%s has no home screen steps', (_browser, userAgent) => {
  expect(installGuide({userAgent, maxTouchPoints: 0})).toBeNull();
});
