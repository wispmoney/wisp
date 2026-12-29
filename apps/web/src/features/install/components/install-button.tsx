import {type ReactElement, cloneElement} from 'react';

import type {InstallWay} from '../use-install';
import {type InstallPress, useInstallSteps} from './use-install-steps';

export function InstallButton({
  way,
  trigger,
}: {
  way: InstallWay;
  trigger: ReactElement<Partial<InstallPress>>;
}) {
  const {press, steps} = useInstallSteps(way);
  return (
    press && (
      <>
        {cloneElement(trigger, press)}
        {steps}
      </>
    )
  );
}
