import {useMutation, useQueryClient} from '@tanstack/react-query';

import {notice} from '@/components/core/notice';
import {leaveDemoBehind} from '@/query-client';
import {api, isReportedElsewhere} from '@/utils/api';
import {unsubscribeDevice} from '@/utils/push-device';
import {HttpError} from '@/utils/request-errors';
import {SITE_URL} from '@/utils/site-url';
import {sendOrFind} from '@/utils/unconfirmed-write';

type Ended = 'ended';

const endedIfLoggedOut = (error: unknown): Ended => {
  if (error instanceof HttpError && error.status === 401) return 'ended';
  throw error;
};

const logOut = () =>
  api
    .post('/auth/logout', undefined, {expectUnauthorized: true, failsInPlace: true})
    .then((): Ended => 'ended', endedIfLoggedOut);

const findEnded = () =>
  api.get('/accounts/me', {expectUnauthorized: true}).then(() => undefined, endedIfLoggedOut);

export function useLeaveDemo() {
  const queryClient = useQueryClient();
  const {mutate, isPending, isSuccess, isError} = useMutation({
    mutationFn: async () => {
      await sendOrFind(queryClient, logOut, findEnded);
      leaveDemoBehind();
      await unsubscribeDevice().catch(() => {});
      window.location.assign(SITE_URL);
    },
    onError: (error) => {
      if (!isReportedElsewhere(error)) notice.failure("Couldn't leave the demo. Try again.");
    },
  });
  return {leaveDemo: () => mutate(), isLeaving: isPending || isSuccess, hasFailed: isError};
}
