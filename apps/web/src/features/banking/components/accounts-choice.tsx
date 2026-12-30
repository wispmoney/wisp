import {type ReactNode, useState} from 'react';

import {useReportAccounts} from '../api/use-report-accounts';
import {AccountChooser} from './account-chooser';

export function AccountsChoice({
  chosen,
  onChoose,
  children,
}: {
  chosen: string[] | undefined;
  onChoose: (accounts: string[] | undefined) => void;
  children: (open: (opener: HTMLElement) => void) => ReactNode;
}) {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const {accounts, failure} = useReportAccounts();
  return (
    <>
      {children((pressed) => {
        setOpener(pressed);
        setIsOpen(true);
      })}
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
