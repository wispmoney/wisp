import {createContext, use} from 'react';

import type {Opener} from '@/hooks/use-opener';
import type {MovingPart} from '@/utils/moving-part';

type InForce = {
  chosen: string[] | undefined;
  chip: MovingPart;
  openChooser: (element: HTMLElement, opener: Opener) => void;
};

export const AccountsInForceContext = createContext<InForce | null>(null);

export const useAccountsInForce = () => use(AccountsInForceContext)!;
