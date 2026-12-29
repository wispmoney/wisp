import type {Account} from '@wisp/contracts';

import {forgetConnectingBank} from './connecting-bank';
import {forgetPagesBefore} from './page-before';
import {forgetReturnPage, keepTabAccount, storedTabAccountId} from './return-page';

let lastAccountId: string | null = null;

export function forgetTabVisit() {
  lastAccountId = null;
  keepTabAccount(null);
  forgetReturnPage();
  forgetPagesBefore();
  forgetConnectingBank();
}

export function noteTabAccount(account: Account) {
  const last = lastAccountId ?? storedTabAccountId();
  const isAnother = last !== null && last !== account.id;
  if (isAnother) forgetTabVisit();
  lastAccountId = account.id;
  keepTabAccount(account.isEmailVerified ? account.id : null);
  return {isAnother};
}
