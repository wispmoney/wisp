import {z} from 'zod';

import {readStorage, writeStorage} from './storage';

const RETURN_PAGE_KEY = 'wisp-return-page';

const returnPageSchema = z.object({
  accountId: z.string(),
  href: z.string(),
  shownAs: z.string().optional(),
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

export const keepReturnPage = (page: ReturnPage) =>
  writeStorage('session', RETURN_PAGE_KEY, JSON.stringify(page));

export const forgetReturnPage = () => writeStorage('session', RETURN_PAGE_KEY, null);

function storedReturnPage() {
  try {
    return returnPageSchema.safeParse(JSON.parse(readStorage('session', RETURN_PAGE_KEY) ?? ''))
      .data;
  } catch {
    return undefined;
  }
}

export function returnPageOf(accountId: string) {
  const stored = storedReturnPage();
  return stored?.accountId === accountId && isWispAddress(stored.href) ? stored : undefined;
}
