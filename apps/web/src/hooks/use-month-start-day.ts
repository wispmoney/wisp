import {useCurrentAccount} from './use-current-account';

export const useMonthStartDay = () =>
  useCurrentAccount({skipFetch: true}).currentAccount?.monthStartDay ?? 1;
