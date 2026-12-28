import {Switch} from '@/components/core/switch';
import {hideAmounts, useAmountsHidden} from '@/utils/hidden-amounts';

export function HideAmountsSetting() {
  return (
    <Switch
      label='Hide amounts'
      detail='Names, percentages and the shape of charts stay visible.'
      checked={useAmountsHidden()}
      onCheckedChange={hideAmounts}
    />
  );
}
