import type {Account} from '@wisp/contracts';

import {forgetConnectingBank} from './connecting-bank';
import {forgetPagesBefore} from './page-before';
import {forgetReturnPage, keepTabAccount, tabAccountId} from './return-page';

export function forgetTabVisit() {
  forgetReturnPage();
  forgetPagesBefore();
  forgetConnectingBank();
}

const keepAccount = (account: Account) =>
  keepTabAccount(account.isEmailVerified ? account.id : null);

export function noteTabAccount(account: Account) {
  const last = tabAccountId();
  if (last !== null && last !== account.id) forgetTabVisit();
  keepAccount(account);
}

export function startTabVisit(account: Account) {
  if (tabAccountId() === account.id) forgetReturnPage();
  else forgetTabVisit();
  keepAccount(account);
}
