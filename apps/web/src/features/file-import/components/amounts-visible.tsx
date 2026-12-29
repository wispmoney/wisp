import {StepHint} from '@/components/core/step-page';
import {useAmountsHidden} from '@/utils/hidden-amounts';

export function AmountsVisible() {
  if (!useAmountsHidden()) return null;
  return <StepHint>Amounts are visible here so you can check them.</StepHint>;
}
