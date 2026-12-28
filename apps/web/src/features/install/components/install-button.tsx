import {type MouseEvent, type ReactElement, cloneElement, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {promptInstall} from '@/utils/installed-app';

import type {InstallWay} from '../use-install';
import {HomeScreenSteps} from './home-screen-steps';

export function InstallButton({
  way,
  trigger,
}: {
  way: InstallWay;
  trigger: ReactElement<{onClick?: (event: MouseEvent<HTMLElement>) => void}>;
}) {
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  if (way !== 'steps' && way !== 'prompt' && !open) return null;
  const install = (event: MouseEvent<HTMLElement>) => {
    if (way === 'prompt') return void promptInstall();
    setOpener(event.currentTarget);
    setOpen(true);
  };
  return (
    <>
      {cloneElement(trigger, {
        onClick: install,
        ...(way === 'steps' && {'aria-haspopup': 'dialog', 'aria-expanded': open}),
      } as object)}
      {(way === 'steps' || open) && (
        <Layer
          open={open}
          title='Add Wisp to your Home Screen'
          opener={opener}
          onClose={() => setOpen(false)}
        >
          <HomeScreenSteps />
        </Layer>
      )}
    </>
  );
}
