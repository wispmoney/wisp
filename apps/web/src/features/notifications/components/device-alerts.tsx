import {useEffect} from 'react';

import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {registerExistingSubscription} from '../api/use-notifications';
import {useRestoreDeviceSubscription} from '../api/use-restore-device-subscription';
import {setAppBadge} from '../utils/push-device';

export function DeviceAlerts() {
  const uncategorized = useGetBankTransactionReviewCounts().reviewCounts?.uncategorized;
  const {currentAccount, isConfirmed} = useCurrentAccount({skipFetch: true});
  const confirmedAccountId = isConfirmed ? currentAccount?.id : undefined;

  useEffect(() => {
    if (uncategorized !== undefined) setAppBadge(uncategorized);
  }, [uncategorized]);
  useEffect(() => () => setAppBadge(0), []);

  useEffect(() => {
    if (!confirmedAccountId) return;
    void registerExistingSubscription().catch(() => {
      /* Alerts resume the next time Wisp opens. */
    });
  }, [confirmedAccountId]);
  useRestoreDeviceSubscription(!!confirmedAccountId);

  return null;
}
