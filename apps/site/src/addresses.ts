export const APP_URL = 'https://app.wispmoney.com';

export const TO_APP = {rel: 'noreferrer', 'data-carries-source': true} as const;

export type SiteLink = {name: string; href: string} & Partial<typeof TO_APP>;

export const SOURCE_CODE: SiteLink = {
  name: 'Public source code',
  href: 'https://github.com/wispmoney/wisp',
};
export const LOG_IN: SiteLink = {name: 'Log in', href: `${APP_URL}/login`, ...TO_APP};
export const HELP: SiteLink = {name: 'Help', href: `${APP_URL}/help`, ...TO_APP};

export const BANK_GUIDES: SiteLink = {name: 'Bank guides', href: '/guides'};

export const HEADER_LINKS = [BANK_GUIDES, HELP];
