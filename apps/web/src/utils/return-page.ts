import {z} from 'zod';

import {isInSettings} from './is-in-settings';
import {readStorage, writeStorage} from './storage';

const RETURN_PAGE_KEY = 'wisp-return-page';
const TAB_ACCOUNT_KEY = 'wisp-tab-account';

const returnPageSchema = z.object({
  accountId: z.string().nullable(),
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

const storeReturnPage = (page: ReturnPage | null) =>
  writeStorage('session', RETURN_PAGE_KEY, page && JSON.stringify(page));

export function keepFirstReturnPage({href}: {href: string}) {
  const accountId = readStorage('session', TAB_ACCOUNT_KEY);
  if (accountId) {
    storeReturnPage({accountId, href});
    keepTabAccount(null);
    return;
  }
  const stored = storedReturnPage();
  const path = pathOf(href);
  if (isInSettings(path)) {
    if (!stored || pathOf(stored.href) !== path) storeReturnPage({accountId: null, href: path});
  } else if (stored?.accountId === null) storeReturnPage(null);
}

export function forgetReturnPage() {
  storeReturnPage(null);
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

export function returnAddressOf(accountId: string) {
  const stored = storedReturnPage();
  if (!stored || !isWispAddress(stored.href)) return undefined;
  if (stored.accountId === accountId) return stored.href;
  const path = pathOf(stored.href);
  return isInSettings(path) ? path : undefined;
}
