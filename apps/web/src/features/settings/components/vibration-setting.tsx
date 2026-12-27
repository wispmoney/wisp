import {useState} from 'react';

import {Switch} from '@/components/core/switch';
import {canVibrate, isMotionReduced, isVibrationOn, setVibration} from '@/utils/vibration';

export function VibrationSetting() {
  const [on, setOn] = useState(isVibrationOn);
  if (!canVibrate()) return null;
  return (
    <Switch
      label='Vibration'
      detail='A short pulse when a change is saved.'
      whyOff={isMotionReduced() ? 'Off because your device reduces motion.' : undefined}
      checked={on && !isMotionReduced()}
      onCheckedChange={(next) => {
        setOn(next);
        setVibration(next);
      }}
    />
  );
}
