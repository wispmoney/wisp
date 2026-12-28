import {useEffect, useState} from 'react';

import {useCurrentAccountId} from '@/hooks/use-current-account';
import {firstHomeOf, forgetFirstHome} from '@/utils/first-home';

export function useFirstHome() {
  const accountId = useCurrentAccountId();
  const [first] = useState(() => firstHomeOf(accountId));
  useEffect(() => forgetFirstHome, []);
  return first;
}
