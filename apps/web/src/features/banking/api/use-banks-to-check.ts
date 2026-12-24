import {useBankSync} from '@/hooks/use-current-account';

import {getAutomaticSyncProblem, isConsentEndingSoon} from '../utils/bank-sync-status';
import {useGetAllBankConnections} from './use-get-all-bank-connections';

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

export function useBanksToCheck() {
  const {bankConnections} = useGetAllBankConnections();
  const connections = useBankSync() ? (bankConnections ?? []) : [];
  const problems = connections.filter(getAutomaticSyncProblem).length;
  const endingSoon = connections.filter(isConsentEndingSoon).length;
  return [problemsLabel(problems), endingSoonLabel(endingSoon)].filter(Boolean).join(' and ');
}
