import type {AnyRouter} from '@tanstack/react-router';
import type {Account} from '@wisp/contracts';

import {connectingBank, forgetConnectingBank} from './connecting-bank';
import {forgetPagesBefore, forgetPagesOfOthers} from './page-before';
import {forgetReturnPage, forgetReturnPageOfOthers, keepTabAccount} from './return-page';

export function forgetTabVisit() {
  forgetReturnPage();
  forgetPagesBefore();
  forgetConnectingBank();
}

function forgetVisitOfOthers(accountId: string) {
  forgetReturnPageOfOthers(accountId);
  forgetPagesOfOthers(accountId);
  if (!connectingBank(accountId)) forgetConnectingBank();
}

export function noteTabAccount(account: Account) {
  forgetVisitOfOthers(account.id);
  keepTabAccount(account.isEmailVerified ? account.id : null);
}

export const forgetVisitOfOthersAtEachPage = (
  router: Pick<AnyRouter, 'subscribe'>,
  shownAccountId: () => string | undefined,
) =>
  router.subscribe('onBeforeLoad', () => {
    const accountId = shownAccountId();
    if (accountId) forgetVisitOfOthers(accountId);
  });
