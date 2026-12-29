import {BANK_CONNECTION_ERROR_COPY} from '@wisp/contracts';
import {FileQuestion} from 'lucide-react';
import {useEffect, useEffectEvent, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer, type LayerProps} from '@/components/core/layer';
import {StateBlock} from '@/components/core/state-block';
import {StepMovement} from '@/components/core/step-movement';
import {useBankRemoval} from '@/features/banking/api/running-bank-removal';
import type {AccountEntry} from '@/features/banking/utils/account-groups';
import {useIsAccountRemoval} from '@/features/file-import/api/use-bank-account-settings';
import {useOpenersIn} from '@/hooks/use-opener';

import {BalanceStep} from './balance-step';
import {BankStep} from './bank-step';
import {NameStep} from './name-step';
import {type AccountContext, type EditedPart, Overview} from './overview';

type Step = 'details' | EditedPart;

const TITLES: Record<Step, string> = {
  details: 'Account',
  name: 'Name',
  bank: 'Bank',
  balance: 'Balance today',
};

const DETAILS: {step: Step} = {step: 'details'};

type AccountDetailsProps = AccountContext &
  Pick<LayerProps, 'panel' | 'onClose' | 'alreadyOpen' | 'returnTo'> & {
    accountId: string | undefined;
    entry: AccountEntry | undefined;
    banks: string[];
  };

export function AccountDetails({accountId, entry, alreadyOpen, ...props}: AccountDetailsProps) {
  const open = Boolean(accountId);
  const [shown, setShown] = useState({accountId, entry, open, alreadyOpen});
  if (open !== shown.open || (open && (accountId !== shown.accountId || entry !== shown.entry)))
    setShown({
      accountId: accountId ?? shown.accountId,
      entry: open ? entry : shown.entry,
      open,
      alreadyOpen:
        shown.open && (accountId ?? shown.accountId) === shown.accountId
          ? shown.alreadyOpen
          : shown.open,
    });
  if (!shown.accountId) return null;
  return (
    <Session
      key={shown.accountId}
      accountId={shown.accountId}
      open={open}
      entry={shown.entry}
      alreadyOpen={shown.alreadyOpen}
      {...props}
    />
  );
}

function useIsDeleted(accountId: string, entry: AccountEntry | undefined) {
  const [connectionId, setConnectionId] = useState(entry?.connection.id);
  if (entry && entry.connection.id !== connectionId) setConnectionId(entry.connection.id);
  const withBank = useBankRemoval(connectionId, 'success');
  const alone = useIsAccountRemoval(accountId, 'success');
  return alone || (withBank !== undefined && withBank.keepAccounts !== true);
}

function Session({
  accountId,
  open,
  entry,
  banks,
  panel,
  alreadyOpen,
  returnTo,
  onClose,
  ...context
}: AccountDetailsProps & {accountId: string; open: boolean}) {
  const isDeleted = useIsDeleted(accountId, entry);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (isDeleted) close();
  }, [isDeleted]);
  const [visit, setVisit] = useState<{step: Step}>(DETAILS);
  const {step} = visit;
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setVisit(DETAILS);
  }
  const openers = useOpenersIn('account');
  const back = () => setVisit(DETAILS);
  const done = () => setVisit((current) => (current === visit ? DETAILS : current));
  const body = () => {
    if (!entry)
      return (
        <StateBlock
          icon={<FileQuestion />}
          title={BANK_CONNECTION_ERROR_COPY.bank_account_not_found.title}
          detail={BANK_CONNECTION_ERROR_COPY.bank_account_not_found.description}
          action={
            <Button variant='soft' onClick={onClose}>
              Close
            </Button>
          }
        />
      );
    const {account, connection} = entry;
    switch (step) {
      case 'details':
        return <Overview entry={entry} onEdit={(part) => setVisit({step: part})} {...context} />;
      case 'name':
        return <NameStep account={account} connection={connection} footer={footer} onDone={done} />;
      case 'bank':
        return <BankStep account={account} connection={connection} banks={banks} onDone={done} />;
      case 'balance':
        return <BalanceStep account={account} footer={footer} onDone={done} />;
    }
  };
  const saves = entry && (step === 'name' || step === 'balance');
  return (
    <Layer
      open={open}
      alreadyOpen={alreadyOpen}
      keepsPlace
      fillsPhone
      title={TITLES[step]}
      opener={null}
      returnTo={returnTo}
      panel={panel}
      onClose={onClose}
      onBack={step === 'details' ? undefined : back}
      footer={saves && <div ref={setFooter} className='w-full' />}
    >
      <div {...openers}>
        <StepMovement step={step} place={step === 'details' ? 0 : 1} className='flex flex-col'>
          {body()}
        </StepMovement>
      </div>
    </Layer>
  );
}
