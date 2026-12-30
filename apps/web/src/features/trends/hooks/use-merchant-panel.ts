import {useLayoutEffect, useRef, useState} from 'react';

import {useDetailsSteps} from '@/hooks/use-details';
import {useDetailsPlace} from '@/hooks/use-details-place';

import {merchantRow} from '../utils/merchant-row';

export function useMerchantPanel(merchant: string | undefined) {
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const {close} = useDetailsSteps();
  const last = useRef(merchant);
  useLayoutEffect(() => {
    if (merchant) last.current = merchant;
  }, [merchant]);
  useDetailsPlace({
    panel,
    opener: () => (last.current ? merchantRow(last.current) : null),
    close: () => close(),
  });
  return setPanel;
}
