import type {EmptyWords} from '@/components/core/empty-text';

import type {EmptyPeriod} from '../utils/empty-period';
import type {ShownPeriod} from '../utils/shown-period';
import {OpenAccounts} from './open-accounts';

export const wordsOf = (
  {title, detail, goTo, isAllHidden}: EmptyPeriod,
  stepTo: (period: ShownPeriod) => EmptyWords['step'],
): EmptyWords => ({
  title,
  detail,
  step: isAllHidden ? <OpenAccounts /> : goTo && stepTo(goTo),
});
