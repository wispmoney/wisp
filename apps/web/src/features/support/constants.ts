export const SUPPORT_EMAIL = 'support@wispmoney.com';

export const TEXT_LINK =
  'text-foreground underline decoration-muted underline-offset-4 hover:decoration-foreground';

/** The controller's entry in the Dutch business register (KvK), named in the privacy notice and Terms. */
export const CONTROLLER_KVK_NUMBER = '42233518';
export const CONTROLLER_VAT_NUMBER = 'NL005604665B28';

/** Help's section listing Wisp's own addresses; emails and the login page link to it. */
export const OFFICIAL_ADDRESSES_ID = 'official-addresses';

/**
 * The supported browsers, the `browserslist` list in package.json, as Help and Terms state them. The old-browser
 * message in `public/browser-check.js` repeats it; `test/unit/supported-browsers.spec.ts` keeps all three in step.
 */
export const SUPPORTED_BROWSERS =
  'Chrome and Edge 111 or later, Firefox 128 or later, Safari 16.4 or later, and Samsung Internet 22 or later';
