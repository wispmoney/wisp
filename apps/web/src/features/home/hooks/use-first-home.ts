import {useSyncExternalStore} from 'react';

import {useCurrentAccountId} from '@/hooks/use-current-account';
import {firstHome, firstHomeOf, watchFirstHome} from '@/utils/first-home';

export const useFirstHome = () =>
  firstHomeOf(useCurrentAccountId(), useSyncExternalStore(watchFirstHome, firstHome));
