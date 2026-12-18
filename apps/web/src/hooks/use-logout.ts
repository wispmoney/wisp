import {useMutation} from '@tanstack/react-query';
import {toast} from 'sonner';

import {unsubscribeDevice} from '@/features/notifications/utils/push-device';
import {signOut} from '@/query-client';
import {beginLogout, completePendingLogout} from '@/utils/api';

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
        toast.error("Couldn't confirm the logout", {
          description:
            'Your saved data is removed from this device. Wisp finishes logging out once it is reachable.',
          id: 'logout-unconfirmed',
        });
    },
  });

  return {logOut, isPending};
};
