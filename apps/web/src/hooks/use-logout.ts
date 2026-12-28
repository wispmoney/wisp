import {useMutation} from '@tanstack/react-query';

import {notice} from '@/components/core/notice';
import {signOut} from '@/query-client';
import {
  beginLogout,
  completePendingLogout,
  firstLogoutTryGivenUp,
  hasSomeoneElseSignedIn,
} from '@/utils/api';
import {unsubscribeDevice} from '@/utils/push-device';

import {useCurrentAccountId} from './use-current-account';

const warnUnconfirmed = () =>
  notice.failure("Couldn't finish logging out", {
    description:
      'Your saved data is removed from this device. Logging out finishes when Wisp can be reached.',
    id: 'logout-unconfirmed',
  });

export const useLogOut = () => {
  const accountId = useCurrentAccountId();
  const {mutateAsync: logOut, isPending} = useMutation({
    mutationFn: async () => {
      beginLogout();
      const confirming = completePendingLogout().then(
        () => true,
        () => false,
      );
      const firstTry = await Promise.race([confirming, firstLogoutTryGivenUp()]);
      const isTakenOver = firstTry === true && hasSomeoneElseSignedIn(accountId);
      if (!isTakenOver) signOut();
      void confirming.then((confirmed) => confirmed || warnUnconfirmed());
      const unsubscribed = unsubscribeDevice().catch(() => {});
      if (isTakenOver) {
        await unsubscribed;
        window.location.replace('/login');
      }
    },
  });

  return {logOut, isPending};
};
