import {useState} from 'react';

import {Switch} from '@/components/core/switch';
import {hideAmounts, useAmountsHidden} from '@/utils/hidden-amounts';

import {SETTING_SAVE_FAILED} from '../api/use-patch-account';

export function HideAmountsSetting() {
  const [isRefused, setIsRefused] = useState(false);
  return (
    <Switch
      label='Hide amounts'
      detail='For showing Wisp to someone. Names, percentages and the shape of charts stay visible.'
      checked={useAmountsHidden()}
      failure={{text: isRefused ? SETTING_SAVE_FAILED : undefined, room: [SETTING_SAVE_FAILED]}}
      onCheckedChange={(next) => setIsRefused(!hideAmounts(next))}
    />
  );
}
