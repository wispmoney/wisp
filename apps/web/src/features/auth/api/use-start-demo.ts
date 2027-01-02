import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account, DemoStart, DemoStartRequest} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY, currentAccountQuery} from '@/hooks/use-current-account';
import {leaveForDemo, queryClient, signIn} from '@/query-client';
import {api} from '@/utils/api';
import {arrivedFrom} from '@/utils/arrived-from';
import {unsubscribeDevice} from '@/utils/push-device';
import {HttpError, NetworkError} from '@/utils/request-errors';
import {SITE_URL} from '@/utils/site-url';
import {browserTimeZone} from '@/utils/time-zones';

function busyPage() {
  const page = new URL('/busy', SITE_URL);
  for (const [name, value] of Object.entries(arrivedFrom()))
    if (value) page.searchParams.set(name, value);
  return page.href;
}

const isOutcomeUnknown = (error: unknown) => {
  if (error instanceof NetworkError) return error.sent;
  return !(error instanceof HttpError) || error.status >= 500;
};

async function outcomeFromServer(error: unknown): Promise<DemoStart['outcome']> {
  const before = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
  const now = await api.get<Account>('/accounts/me', {expectUnauthorized: true}).catch(() => null);
  if (now?.isDemo) return 'started';
  if (before && before.id !== now?.id) leaveForDemo(null);
  throw error;
}

export function useStartDemo() {
  const navigate = useNavigate();

  const {
    mutateAsync: startDemo,
    isPending,
    data: outcome,
  } = useMutation({
    mutationFn: async ({leavesAccount}: Pick<DemoStartRequest, 'leavesAccount'>) => {
      const request = {timeZone: browserTimeZone(), leavesAccount} satisfies DemoStartRequest;
      const outcome = await api.post<DemoStart>('/demo', request, {failsInPlace: true}).then(
        (answer) => answer.outcome,
        (error: unknown) => {
          if (!isOutcomeUnknown(error)) throw error;
          return outcomeFromServer(error);
        },
      );
      if (outcome === 'busy' || outcome === 'closed') window.location.replace(busyPage());
      if (outcome === 'logged_in') await queryClient.fetchQuery(currentAccountQuery);
      if (outcome !== 'started') return outcome;
      leaveForDemo(arrivedFrom());
      if (leavesAccount) await unsubscribeDevice().catch(() => {});
      signIn(await api.get<Account>('/accounts/me'));
      await navigate({to: '/', replace: true});
      return outcome;
    },
  });
  const isLeaving = outcome !== undefined && outcome !== 'logged_in';
  return {startDemo, isStarting: isPending || isLeaving};
}
