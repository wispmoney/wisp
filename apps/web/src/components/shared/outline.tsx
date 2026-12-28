import {
  IsRestoringProvider,
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from '@tanstack/react-query';
import {type ReactNode, use, useState} from 'react';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {WaitsForNothing} from '@/hooks/use-is-in-time';
import {cn} from '@/utils/cn';

import {PageStatus} from './page-status';
import {Look, type OutlineLook} from './use-outline';

function useUnanswered() {
  const real = useQueryClient();
  const [client] = useState(() => {
    const unanswered = new QueryClient();
    unanswered.setQueryData(CURRENT_ACCOUNT_KEY, real.getQueryData(CURRENT_ACCOUNT_KEY));
    return unanswered;
  });
  return client;
}

export function Outline({look, children}: {look: OutlineLook; children: ReactNode}) {
  return (
    // TanStack Query: under a restoring provider a query neither subscribes nor fetches.
    <IsRestoringProvider value>
      <QueryClientProvider client={useUnanswered()}>
        <PageStatus value={null}>
          <WaitsForNothing value>
            <Look value={look}>
              <OutlinePlace>{children}</OutlinePlace>
            </Look>
          </WaitsForNothing>
        </PageStatus>
      </QueryClientProvider>
    </IsRestoringProvider>
  );
}

export function OutlinePlace({children}: {children: ReactNode}) {
  const look = use(Look);
  if (!look) return children;
  return (
    <div
      inert
      aria-hidden
      data-outline={look}
      data-sweeps={look === 'sweep' || undefined}
      className='outline-page'
    >
      {children}
    </div>
  );
}

export function OutlineControls({
  isOff,
  className,
  children,
}: {
  isOff: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      inert={isOff}
      aria-hidden={isOff || undefined}
      className={cn(isOff && 'opacity-50', className)}
    >
      {children}
    </div>
  );
}
