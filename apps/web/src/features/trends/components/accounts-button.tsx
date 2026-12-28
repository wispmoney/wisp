import {Wallet} from 'lucide-react';
import {useState} from 'react';

import {IconButton} from '@/components/core/icon-button';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {AccountChooser} from '@/features/banking/components/account-chooser';
import {countText} from '@/utils/count-label';

export function AccountsButton({
  chosen,
  onChoose,
}: {
  chosen: string[] | undefined;
  onChoose: (accounts: string[] | undefined) => void;
}) {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const {accounts, failure} = useReportAccounts();
  return (
    <>
      <IconButton
        label={chosen ? `Accounts, ${countText(chosen.length)} chosen` : 'Accounts, all'}
        icon={<Wallet />}
        aria-haspopup='dialog'
        variant={chosen ? 'chosen' : 'bare'}
        onClick={(event) => {
          setOpener(event.currentTarget);
          setIsOpen(true);
        }}
      />
      <AccountChooser
        open={isOpen}
        opener={opener}
        onClose={() => setIsOpen(false)}
        accounts={accounts}
        failure={failure}
        value={chosen}
        onChoose={onChoose}
      />
    </>
  );
}
