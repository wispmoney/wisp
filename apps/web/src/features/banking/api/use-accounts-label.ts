import {accountsLabel} from '../utils/filter-label';
import {useAccountNames} from './use-account-names';

export function useAccountsLabel() {
  const names = useAccountNames();
  return (chosen: string[]) => accountsLabel(chosen, names);
}
