import {onlineManager} from '@tanstack/react-query';
import {RouterProvider} from '@tanstack/react-router';
import React, {useEffect, useState} from 'react';

import {BrandSymbol} from '@/components/core/brand-symbol';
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

type Shown = {screen: 'splash' | 'inside' | 'outside'} | {screen: 'cant-open'; error: unknown};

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
  const isShowingSavedSession = isSavedSessionUnconfirmed && !isOnline;
  useEffect(() => {
    if (isShowingSavedSession) markSavedSessionShown();
  }, [isShowingSavedSession]);
  useEffect(() => {
    if (isAuthenticated) markSignedIn();
  }, [isAuthenticated]);

  const [last, setLast] = useState<Shown>({screen: 'splash'});
  const next = (): Shown => {
    if (!isAuthenticated && last.screen === 'outside') return last;
    if (isUnavailable || (!isOnline && !isAuthenticated)) return {screen: 'cant-open', error};
    if (isPending) return last.screen === 'cant-open' ? last : {screen: 'splash'};
    if (isSavedSessionUnconfirmed && isOnline && !wasSavedSessionShown()) return {screen: 'splash'};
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
    if (shown.screen === 'splash') return <LoadingScreen />;
    return (
      <React.Suspense fallback={<LoadingScreen />}>
        <RouterProvider router={router} context={{isAuthenticated, isEmailVerified}} />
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

function LoadingScreen() {
  return (
    <div className='flex h-dvh items-center justify-center bg-paper'>
      {/* Motion: starts a fade at opacity 0.001, which Chrome counts as the first paint. */}
      <div className='animate-loading-logo motion-reduce:[animation-duration:0s]'>
        <BrandSymbol size='splash' />
      </div>
    </div>
  );
}
