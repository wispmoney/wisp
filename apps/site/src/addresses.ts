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
export const SECURITY_POLICY: SiteLink = {
  name: 'Security policy',
  href: `${REPOSITORY}/security/policy`,
};
export const sourceFile = (path: string) => `${REPOSITORY}/blob/main/${path}`;
export const commit = (id: string) => `${REPOSITORY}/commit/${id}`;

export const LOG_IN: SiteLink = {name: 'Log in', href: `${APP_URL}/login`, ...TO_APP};
export const HELP: SiteLink = {name: 'Help', href: `${APP_URL}/help`, ...TO_APP};

export const PRIVACY = {href: `${APP_URL}/privacy`, ...TO_APP};
export const AI_IN_PRIVACY = {
  href: `${APP_URL}/privacy#what-goes-to-the-ai-service`,
  ...TO_APP,
};
export const HELP_WITH_LOGIN = {
  href: `${APP_URL}/help#someone-else-may-have-logged-in`,
  ...TO_APP,
};

export const PRICING: SiteLink = {name: 'Pricing', href: '/pricing'};
export const ABOUT: SiteLink = {name: 'About', href: '/about'};
export const CHANGELOG: SiteLink = {name: 'Changelog', href: '/changelog'};
export const SECURITY: SiteLink = {name: 'Security', href: '/security'};
export const SUPPORT: SiteLink = {name: SUPPORT_EMAIL, href: `mailto:${SUPPORT_EMAIL}`};

export const HEADER_LINKS = [HELP];
