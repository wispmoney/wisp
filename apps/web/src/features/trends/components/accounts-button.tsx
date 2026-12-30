import {SlidersHorizontal} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';
import {useAccountsInForce} from '@/features/banking/hooks/use-accounts-in-force';
import {formatCount} from '@/utils/count';

import {ACCOUNTS_BUTTON} from '../utils/accounts-opener';

export function AccountsButton() {
  const {chosen, openChooser} = useAccountsInForce();
  return (
    <IconButton
      label={
        chosen ? `Filter by account, ${formatCount(chosen.length)} chosen` : 'Filter by account'
      }
      icon={<SlidersHorizontal />}
      aria-haspopup='dialog'
      data-report-opener={ACCOUNTS_BUTTON.name}
      variant={chosen ? 'chosen' : 'bare'}
      onClick={(event) => openChooser(event.currentTarget, ACCOUNTS_BUTTON)}
    />
  );
}
