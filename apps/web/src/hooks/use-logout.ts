import {useMutation} from '@tanstack/react-query';

import {notice} from '@/components/core/notice';
import {signOut} from '@/query-client';
import {beginLogout, completePendingLogout} from '@/utils/api';
import {unsubscribeDevice} from '@/utils/push-device';

export const useLogOut = () => {
  const {mutateAsync: logOut, isPending} = useMutation({
    mutationFn: async () => {
      try {
        beginLogout();
        await completePendingLogout();
        return true;
      } catch {
        return false;
      } finally {
        signOut();
        void unsubscribeDevice().catch(() => {});
      }
    },
    onSuccess: (confirmed) => {
      if (!confirmed)
        notice.failure("Couldn't confirm the logout", {
          description:
            'Your saved data is removed from this device. Logging out finishes once Wisp is reachable.',
          id: 'logout-unconfirmed',
        });
    },
  });

  return {logOut, isPending};
};
