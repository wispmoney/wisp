import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account, DemoStart, DemoStartRequest} from '@wisp/contracts';

import {signIn} from '@/query-client';
import {api} from '@/utils/api';
import {arrivedFrom} from '@/utils/arrived-from';
import {keepDemoSource} from '@/utils/demo-source';
import {unsubscribeDevice} from '@/utils/push-device';
import {SITE_URL} from '@/utils/site-url';
import {browserTimeZone} from '@/utils/time-zones';

import {learnLogin} from './open-sign-up';

function busyPage() {
  const page = new URL('/busy', SITE_URL);
  for (const [name, value] of Object.entries(arrivedFrom()))
    if (value) page.searchParams.set(name, value);
  return page.href;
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
      const {outcome} = await api.post<DemoStart>('/demo', request, {failsInPlace: true});
      if (outcome === 'busy' || outcome === 'closed') window.location.replace(busyPage());
      if (outcome === 'logged_in') await learnLogin();
      if (outcome !== 'started') return outcome;
      const source = arrivedFrom();
      if (leavesAccount) await unsubscribeDevice().catch(() => {});
      signIn(await api.get<Account>('/accounts/me'));
      keepDemoSource(source);
      await navigate({to: '/', replace: true});
      return outcome;
    },
  });
  const isLeaving = outcome !== undefined && outcome !== 'logged_in';
  return {startDemo, isStarting: isPending || isLeaving};
}
