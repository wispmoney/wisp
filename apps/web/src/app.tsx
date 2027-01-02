import {onlineManager} from '@tanstack/react-query';
import {RouterProvider} from '@tanstack/react-router';
import React, {useEffect, useState} from 'react';

import {Notices} from '@/components/core/notices';
import {CantOpen} from '@/components/shared/layout/cant-open';
import {useAppOpenBankRefresh} from '@/features/banking/api/use-app-open-bank-refresh';
import {useWatchTotalsCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useConnection} from '@/hooks/use-connection';
import {
  markSavedSessionShown,
  useCurrentAccount,
  wasSavedSessionShown,
} from '@/hooks/use-current-account';
import {checkWispAnswers, markSignedIn} from '@/utils/api';

import {startAfreshForAnother} from './query-client';
import {router} from './router';

type Shown = {screen: 'waiting' | 'inside' | 'outside'} | {screen: 'cant-open'; error: unknown};

export function App() {
  const isOnline = useConnection();
  const {
    currentAccount,
    isAuthenticated,
    isPending,
    isEmailVerified,
    isUnavailable,
    error,
    isSavedSessionUnconfirmed,
    refetch,
  } = useCurrentAccount();
  useAppOpenBankRefresh();
  useWatchTotalsCurrency();
  const isDemo = currentAccount?.isDemo === true;
  const isShowingSavedSession = isSavedSessionUnconfirmed && !isOnline;
  useEffect(() => {
    if (isShowingSavedSession) markSavedSessionShown();
  }, [isShowingSavedSession]);
  useEffect(() => {
    if (isAuthenticated) markSignedIn({isDemo});
  }, [isAuthenticated, isDemo]);

  const [last, setLast] = useState<Shown>({screen: 'waiting'});
  const next = (): Shown => {
    if (!isAuthenticated && last.screen === 'outside') return last;
    if (isUnavailable || (!isOnline && !isAuthenticated)) return {screen: 'cant-open', error};
    if (isPending) return last.screen === 'cant-open' ? last : {screen: 'waiting'};
    if (isSavedSessionUnconfirmed && isOnline && !wasSavedSessionShown())
      return {screen: 'waiting'};
    return {screen: isAuthenticated ? 'inside' : 'outside'};
  };
  const shown = next();
  if (
    shown.screen !== last.screen ||
    (shown.screen === 'cant-open' && last.screen === 'cant-open' && shown.error !== last.error)
  )
    setLast(shown);

  const accountInside = shown.screen === 'inside' ? currentAccount : undefined;
  useEffect(() => {
    if (accountInside) startAfreshForAnother(accountInside);
  }, [accountInside]);

  const tryAgain = async () => {
    if (!onlineManager.isOnline()) {
      if (!(await checkWispAnswers())) return;
      onlineManager.setOnline(true);
    }
    await refetch();
  };

  const page = () => {
    if (shown.screen === 'cant-open') return <CantOpen error={shown.error} onTryAgain={tryAgain} />;
    if (shown.screen === 'waiting') return null;
    return (
      <React.Suspense fallback={null}>
        <RouterProvider router={router} context={{isAuthenticated, isEmailVerified, isDemo}} />
      </React.Suspense>
    );
  };

  return (
    <>
      <Notices aboveDock={isAuthenticated && !!isEmailVerified} />
      {page()}
    </>
  );
}
