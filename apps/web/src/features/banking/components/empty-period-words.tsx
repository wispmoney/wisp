import type {EmptyWords} from '@/components/core/empty-text';

import type {EmptyPeriod} from '../utils/empty-period';
import type {ShownPeriod} from '../utils/shown-period';

export const wordsOf = (
  {title, detail, goTo}: EmptyPeriod,
  stepTo: (period: ShownPeriod) => EmptyWords['step'],
): EmptyWords => ({
  title,
  detail,
  step: goTo && stepTo(goTo),
});
