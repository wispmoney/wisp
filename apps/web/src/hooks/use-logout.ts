import {useMutation} from '@tanstack/react-query';

import {notice} from '@/components/core/notice';
import {signOut} from '@/query-client';
import {beginLogout, completePendingLogout, hasSomeoneElseSignedIn} from '@/utils/api';
import {unsubscribeDevice} from '@/utils/push-device';

import {useCurrentAccountId} from './use-current-account';

export const useLogOut = () => {
  const accountId = useCurrentAccountId();
  const {mutateAsync: logOut, isPending} = useMutation({
    mutationFn: async () => {
      beginLogout();
      const confirmed = await completePendingLogout().then(
        () => true,
        () => false,
      );
      const isTakenOver = confirmed && hasSomeoneElseSignedIn(accountId);
      if (!isTakenOver) signOut();
      const unsubscribed = unsubscribeDevice().catch(() => {});
      if (isTakenOver) {
        await unsubscribed;
        window.location.replace('/login');
      }
      return confirmed;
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
