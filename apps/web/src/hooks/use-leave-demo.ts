import {useMutation} from '@tanstack/react-query';

import {notice} from '@/components/core/notice';
import {leaveDemoBehind} from '@/query-client';
import {api, wasToasted} from '@/utils/api';
import {unsubscribeDevice} from '@/utils/push-device';
import {HttpError} from '@/utils/request-errors';
import {SITE_URL} from '@/utils/site-url';

const isLoggedOutAlready = (error: unknown) => error instanceof HttpError && error.status === 401;

export function useLeaveDemo() {
  const {mutate, isPending, isSuccess, isError} = useMutation({
    mutationFn: async () => {
      await api
        .post('/auth/logout', undefined, {expectUnauthorized: true})
        .catch((error: unknown) => {
          if (!isLoggedOutAlready(error)) throw error;
        });
      leaveDemoBehind();
      await unsubscribeDevice().catch(() => {});
      window.location.assign(SITE_URL);
    },
    onError: (error) => {
      if (!wasToasted(error)) notice.failure("Couldn't leave the demo. Try again.");
    },
  });
  return {leaveDemo: () => mutate(), isLeaving: isPending || isSuccess, hasFailed: isError};
}
