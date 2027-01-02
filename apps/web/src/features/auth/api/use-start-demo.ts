import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account, DemoStart, DemoStartRequest} from '@wisp/contracts';

import {leaveForDemo, signIn} from '@/query-client';
import {SessionChangedError, api} from '@/utils/api';
import {arrivedFrom} from '@/utils/arrived-from';
import {rememberDemo} from '@/utils/demo-source';
import {unsubscribeDevice} from '@/utils/push-device';
import {HttpError} from '@/utils/request-errors';
import {SITE_URL} from '@/utils/site-url';
import {browserTimeZone} from '@/utils/time-zones';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

function busyPage() {
  const page = new URL('/busy', SITE_URL);
  for (const [name, value] of Object.entries(arrivedFrom()))
    if (value) page.searchParams.set(name, value);
  return page.href;
}

const wasSessionChangedMeanwhile = (error: unknown) => error instanceof SessionChangedError;
const mayHaveStarted = (error: unknown) =>
  isUnconfirmed(error) || wasSessionChangedMeanwhile(error);

type Start =
  | {state: 'started'}
  | {state: 'refused'; by: 'busy' | 'closed' | 'logged_in'}
  | {state: 'refused'; by: 'failure'; error: unknown}
  | {state: 'unknown'; error: unknown};

const sendStart = (request: DemoStartRequest) =>
  api.post<DemoStart>('/demo', request, {failsInPlace: true}).then(
    ({outcome}): Start =>
      outcome === 'started' ? {state: 'started'} : {state: 'refused', by: outcome},
    (error: unknown): Start =>
      mayHaveStarted(error) ? {state: 'unknown', error} : {state: 'refused', by: 'failure', error},
  );

const isLoggedOut = (error: unknown) => error instanceof HttpError && error.status === 401;

// apps/api/docs/demo-accounts.md, "Start": the old account is left in every tab before asking who is logged in.
async function startAndSettle(
  leavesAccount: boolean | undefined,
): Promise<'in-demo' | 'in-account' | 'on-busy-page'> {
  const source = arrivedFrom();
  const remembered = rememberDemo(source);
  const start = await sendStart({timeZone: browserTimeZone(), leavesAccount});
  if (start.state !== 'refused') leaveForDemo(source);
  else if (start.by !== 'logged_in') {
    remembered.undo();
    if (start.by === 'failure') throw start.error;
    window.location.replace(busyPage());
    return 'on-busy-page';
  }

  const account = await api
    .get<Account>('/accounts/me', {expectUnauthorized: true})
    .catch((error: unknown) => {
      if (isLoggedOut(error)) remembered.undo();
      throw start.state === 'unknown' ? start.error : error;
    });
  if (!account.isDemo || (start.state === 'refused' && !remembered.isFirst)) remembered.undo();
  if (account.isDemo) await unsubscribeDevice().catch(() => {});
  signIn(account);
  if (account.isDemo) return 'in-demo';
  if (start.state === 'unknown') throw start.error;
  return 'in-account';
}

export function useStartDemo() {
  const navigate = useNavigate();
  const {
    mutateAsync: startDemo,
    isPending,
    data: ending,
  } = useMutation({
    mutationFn: async ({leavesAccount}: Pick<DemoStartRequest, 'leavesAccount'>) => {
      const ending = await startAndSettle(leavesAccount);
      if (ending === 'in-demo') await navigate({to: '/', replace: true});
      return ending;
    },
  });
  const isLeaving = ending === 'in-demo' || ending === 'on-busy-page';
  return {startDemo, isStarting: isPending || isLeaving};
}
