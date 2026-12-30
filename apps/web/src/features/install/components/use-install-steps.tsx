import {type MouseEvent, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {promptInstall} from '@/utils/installed-app';

import {type InstallWay, offersInstall} from '../use-install';
import {HomeScreenSteps} from './home-screen-steps';

export type InstallPress = {
  onClick: (event: Pick<MouseEvent<HTMLElement>, 'currentTarget'>) => void;
  'aria-haspopup'?: 'dialog';
  'aria-expanded'?: boolean;
};

export function useInstallSteps(way: InstallWay) {
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const press: InstallPress | undefined =
    offersInstall(way) || open
      ? {
          onClick: (event) => {
            if (way === 'prompt') return void promptInstall();
            setOpener(event.currentTarget);
            setOpen(true);
          },
          ...(way === 'steps' && {'aria-haspopup': 'dialog', 'aria-expanded': open}),
        }
      : undefined;
  const steps = (way === 'steps' || open) && (
    <Layer
      open={open}
      title='Add Wisp to your home screen'
      opener={opener}
      onClose={() => setOpen(false)}
    >
      <HomeScreenSteps />
    </Layer>
  );
  return {press, steps};
}
