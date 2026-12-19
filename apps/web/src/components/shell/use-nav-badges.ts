import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {
  getAutomaticSyncProblemForConnection,
  isConsentEndingSoon,
} from '@/features/banking/utils/bank-sync-status';
import {useBankSync} from '@/hooks/use-current-account';

import type {NavBadge} from './nav-item';

function problemsLabel(problems: number) {
  if (problems === 0) return null;
  if (problems === 1) return 'a bank needs attention';
  return `${problems} banks need attention`;
}

function endingSoonLabel(endingSoon: number) {
  if (endingSoon === 0) return null;
  if (endingSoon === 1) return 'a bank needs reconnecting soon';
  return `${endingSoon} banks need reconnecting soon`;
}

export function useNavBadges() {
  const {reviewCounts} = useGetBankTransactionReviewCounts();
  const {bankConnections} = useGetAllBankConnections();
  const review = reviewCounts?.uncategorized ?? 0;
  const connections = useBankSync() ? (bankConnections ?? []) : [];
  const problems = connections.filter(getAutomaticSyncProblemForConnection).length;
  const endingSoon = connections.filter(isConsentEndingSoon).length;
  const banksLabel = [problemsLabel(problems), endingSoonLabel(endingSoon)]
    .filter(Boolean)
    .join(' and ');
  return (to: string): NavBadge | null => {
    if (to === '/transactions' && review > 0)
      return {count: review, label: `${review} uncategorized`};
    if (to === '/accounts' && banksLabel) return {count: null, label: banksLabel};
    return null;
  };
}

export function useAccountsBadge() {
  return useNavBadges()('/accounts');
}
