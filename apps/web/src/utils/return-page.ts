import {z} from 'zod';

import {isInSettings} from './is-in-settings';
import {readStorage, writeStorage} from './storage';

const RETURN_PAGE_KEY = 'wisp-return-page';
const SETTINGS_PATH_KEY = 'wisp-settings-path';
const TAB_ACCOUNT_KEY = 'wisp-tab-account';

const returnPageSchema = z.object({
  accountId: z.string(),
  href: z.string(),
});

type ReturnPage = z.infer<typeof returnPageSchema>;

export function isWispAddress(address: string) {
  try {
    const {origin, pathname} = new URL(address, location.origin);
    return address.startsWith('/') && origin === location.origin && !pathname.startsWith('//');
  } catch {
    return false;
  }
}

export const keepTabAccount = (accountId: string | null) =>
  writeStorage('session', TAB_ACCOUNT_KEY, accountId);

const pathOf = (href: string) => href.replace(/[?#].*$/, '');

export function keepPageForLogin({href}: {href: string}) {
  const path = pathOf(href);
  writeStorage('session', SETTINGS_PATH_KEY, isInSettings(path) ? path : null);
  const accountId = readStorage('session', TAB_ACCOUNT_KEY);
  if (!accountId) return;
  const returnPage: ReturnPage = {accountId, href};
  writeStorage('session', RETURN_PAGE_KEY, JSON.stringify(returnPage));
  keepTabAccount(null);
}

export function forgetReturnPage() {
  writeStorage('session', RETURN_PAGE_KEY, null);
  writeStorage('session', SETTINGS_PATH_KEY, null);
  keepTabAccount(null);
}

function storedReturnPage() {
  try {
    return returnPageSchema.safeParse(JSON.parse(readStorage('session', RETURN_PAGE_KEY) ?? ''))
      .data;
  } catch {
    return undefined;
  }
}

export function forgetReturnPageOfOthers(accountId: string) {
  if (storedReturnPage()?.accountId !== accountId) writeStorage('session', RETURN_PAGE_KEY, null);
  if (readStorage('session', TAB_ACCOUNT_KEY) !== accountId) keepTabAccount(null);
}

export function returnAddressOf(accountId: string) {
  const settingsPath = readStorage('session', SETTINGS_PATH_KEY) ?? undefined;
  const stored = storedReturnPage();
  if (stored?.accountId !== accountId || !isWispAddress(stored.href)) return settingsPath;
  return settingsPath && settingsPath !== pathOf(stored.href) ? settingsPath : stored.href;
}
