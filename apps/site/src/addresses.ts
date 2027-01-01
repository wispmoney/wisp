import {OFFICIAL_ADDRESSES_ID} from '@/features/support/constants';
import {SUPPORT_EMAIL} from '@/utils/support-email';

export const APP_URL = 'https://app.wispmoney.com';

export const TO_APP = {rel: 'noreferrer', 'data-carries-source': true} as const;

export type SiteLink = {name: string; href: string} & Partial<typeof TO_APP>;

const REPOSITORY = 'https://github.com/wispmoney/wisp';

export const SOURCE_CODE: SiteLink = {name: 'Public source code', href: REPOSITORY};
export const REPORT_A_PROBLEM: SiteLink = {
  name: 'Report a security problem on GitHub',
  href: `${REPOSITORY}/security/advisories/new`,
};

export const LOG_IN: SiteLink = {name: 'Log in', href: `${APP_URL}/login`, ...TO_APP};
export const HELP: SiteLink = {name: 'Help', href: `${APP_URL}/help`, ...TO_APP};

export const inPrivacyNotice = (section: string) => ({
  href: `${APP_URL}/privacy#${section}`,
  ...TO_APP,
});
const inHelp = (topic: string) => ({href: `${APP_URL}/help#${topic}`, ...TO_APP});
export const HELP_WITH_LOGIN = inHelp('someone-else-may-have-logged-in');
export const HELP_WITH_CATEGORY = inHelp('a-transaction-has-the-wrong-category');
export const OFFICIAL_ADDRESSES: SiteLink = {
  name: 'Official addresses',
  ...inHelp(OFFICIAL_ADDRESSES_ID),
};
export const PRIVACY_NOTICE: SiteLink = {
  name: 'Privacy notice',
  href: `${APP_URL}/privacy`,
  ...TO_APP,
};
export const TERMS: SiteLink = {name: 'Terms', href: `${APP_URL}/terms`, ...TO_APP};

const PRODUCT: SiteLink = {name: 'Product', href: '/#product'};
export const PRICING: SiteLink = {name: 'Pricing', href: '/pricing'};
export const ABOUT: SiteLink = {name: 'About', href: '/about'};
export const CHANGELOG: SiteLink = {name: 'Changelog', href: '/changelog'};
export const SECURITY: SiteLink = {name: 'Security', href: '/security'};
export const CONNECTING_A_BANK = '/security#connecting-a-bank';
export const SUPPORT: SiteLink = {name: SUPPORT_EMAIL, href: `mailto:${SUPPORT_EMAIL}`};

export const PREVIEW = '/preview';

export const BANK_GUIDES: SiteLink = {name: 'Banks', href: '/guides'};

export const HEADER_LINKS = [PRODUCT, BANK_GUIDES, SECURITY, PRICING, CHANGELOG, HELP];
