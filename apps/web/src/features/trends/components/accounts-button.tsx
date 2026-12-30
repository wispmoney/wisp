import {SlidersHorizontal} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';
import {AccountsChoice} from '@/features/banking/components/accounts-choice';
import {formatCount} from '@/utils/count';

import {ACCOUNTS_BUTTON} from '../utils/accounts-opener';

export function AccountsButton({
  chosen,
  onChoose,
}: {
  chosen: string[] | undefined;
  onChoose: (accounts: string[] | undefined) => void;
}) {
  return (
    <AccountsChoice chosen={chosen} onChoose={onChoose}>
      {(open) => (
        <IconButton
          label={
            chosen ? `Filter by account, ${formatCount(chosen.length)} chosen` : 'Filter by account'
          }
          icon={<SlidersHorizontal />}
          aria-haspopup='dialog'
          data-report-opener={ACCOUNTS_BUTTON.name}
          variant={chosen ? 'chosen' : 'bare'}
          onClick={(event) => open(event.currentTarget)}
        />
      )}
    </AccountsChoice>
  );
}
