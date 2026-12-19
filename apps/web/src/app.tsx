import {RouterProvider} from '@tanstack/react-router';
import {CloudOff, RotateCw, WifiOff} from 'lucide-react';
import React, {useEffect} from 'react';

import {rateLimitDescription} from '@/components/shared/load-failure';
import {StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Toaster} from '@/components/ui/sonner';
import {useAppOpenBankRefresh} from '@/features/banking/api/use-app-open-bank-refresh';
import {useWatchTotalsCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useConnection} from '@/hooks/use-connection';
import {
  markSavedSessionShown,
  useCurrentAccount,
  wasSavedSessionShown,
} from '@/hooks/use-current-account';
import {ThemeProvider} from '@/providers/theme.provider';
import {markSignedIn} from '@/utils/api';

import Logo from './assets/logo';
import {router} from './router';

const SHELL_TOAST_OFFSET = 'var(--spacing-toast-bottom)';

export function App() {
  const isOnline = useConnection();
  const {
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
  const rateLimitMessage = navigator.onLine ? rateLimitDescription(error) : undefined;
  useEffect(() => {
    if (isShowingSavedSession) markSavedSessionShown();
  }, [isShowingSavedSession]);
  // A session the account check finds, such as one another tab signed in, ends like any other.
  useEffect(() => {
    if (isAuthenticated) markSignedIn();
  }, [isAuthenticated]);
  const inShell = isAuthenticated && !!isEmailVerified;

  const screen = () => {
    if (isUnavailable || (!isOnline && !isAuthenticated))
      return (
        <div className='flex min-h-screen flex-col items-center justify-center gap-6 p-4 sm:p-6'>
          <Logo split className='h-12 w-12 text-primary' />
          <StateMessage
            className='w-full max-w-md'
            tone='error'
            titleAs='h1'
            icon={navigator.onLine ? CloudOff : WifiOff}
            title={rateLimitMessage ? "Couldn't open Wisp" : "Can't reach Wisp"}
            description={
              navigator.onLine
                ? (rateLimitMessage ?? "Wisp isn't answering right now. Try again in a moment.")
                : "You're offline. Connect to the internet, then try again."
            }
          >
            <Button variant='outline' onClick={() => void refetch()}>
              <RotateCw aria-hidden='true' />
              Try again
            </Button>
          </StateMessage>
        </div>
      );
    if (isPending || (isSavedSessionUnconfirmed && isOnline && !wasSavedSessionShown()))
      return <LoadingScreen />;
    return (
      <React.Suspense fallback={<LoadingScreen />}>
        <RouterProvider router={router} context={{isAuthenticated, isEmailVerified}} />
      </React.Suspense>
    );
  };

  return (
    <ThemeProvider storageKey='vite-ui-theme'>
      {screen()}
      <Toaster
        offset={inShell ? {bottom: SHELL_TOAST_OFFSET} : undefined}
        mobileOffset={inShell ? {bottom: SHELL_TOAST_OFFSET} : undefined}
      />
    </ThemeProvider>
  );
}

function LoadingScreen() {
  return (
    <div className='flex h-screen w-screen items-center justify-center bg-background'>
      {/* Motion starts a fade at opacity 0.001, which browsers count as the first paint; CSS starts it at 0. */}
      <div className='animate-loading-logo motion-reduce:[animation-duration:0s]'>
        <Logo split className='h-20 w-20 text-primary' />
      </div>
    </div>
  );
}
