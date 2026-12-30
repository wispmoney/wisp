import {useQuery} from '@tanstack/react-query';
import {BANK_CONNECTION_ERROR_COPY} from '@wisp/contracts';
import {FileQuestion} from 'lucide-react';
import {type ReactNode, useEffect, useEffectEvent, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {IdentityBones} from '@/components/core/identity';
import type {LayerProps} from '@/components/core/layer';
import {WordBone} from '@/components/core/line-bone';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {StateBlock} from '@/components/core/state-block';
import {StepMovement} from '@/components/core/step-movement';
import {useAddData} from '@/features/add-data/use-add-data';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useBankRemoval} from '@/features/banking/api/running-bank-removal';
import {useIsAccountRemoval} from '@/features/banking/api/use-bank-account-settings';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {accountCoverage} from '@/features/banking/utils/account-freshness';
import {type AccountEntry, importedBesideSync} from '@/features/banking/utils/account-groups';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';

import {useJoinedInto} from '../../hooks/use-joined-into';
import {ownerBanks} from '../../utils/account-labels';
import {BalanceStep} from './balance-step';
import {BankStep} from './bank-step';
import {NameStep} from './name-step';
import {type EditedPart, Overview} from './overview';

type Step = 'details' | EditedPart;

const TITLES: Record<Step, string> = {
  details: 'Account',
  name: 'Name',
  bank: 'Bank',
  balance: 'Balance today',
};

const DETAILS: {step: Step} = {step: 'details'};

type AccountStepsProps = {
  accountId: string;
  open: boolean;
  onMoved: (accountId: string) => void;
  onGone: () => void;
  onClose: () => void;
  onOpenTransaction: (id: string) => void;
  children: (layer: Pick<LayerProps, 'title' | 'onBack' | 'footer' | 'children'>) => ReactNode;
};

function useIsDeleted(accountId: string, entry: AccountEntry | undefined) {
  const [connectionId, setConnectionId] = useState(entry?.connection.id);
  if (entry && entry.connection.id !== connectionId) setConnectionId(entry.connection.id);
  const withBank = useBankRemoval(connectionId, 'success');
  const alone = useIsAccountRemoval(accountId, 'success');
  return alone || (withBank !== undefined && withBank.keepAccounts !== true);
}

export function AccountSteps({
  accountId,
  open,
  onMoved,
  onGone,
  onClose,
  onOpenTransaction,
  children,
}: AccountStepsProps) {
  const {bankConnections, ...query} = useGetAllBankConnections();
  const failure = useHeldFailure({...query, data: bankConnections});
  const connections = bankConnections ?? [];
  const {bankSync, openImport, showImport} = useAddData();
  const imports = useBankImports();
  const now = useNow();
  const coverage = useQuery(dataCoverageQueryOptions(useLocalDate()));
  const listed = connections
    .flatMap((connection) => connection.bankAccounts.map((account) => ({account, connection})))
    .find(({account}) => account.id === accountId);
  const isDeleted = useIsDeleted(accountId, listed);
  const joinedInto = useJoinedInto(accountId, connections);
  const isGone = isDeleted || joinedInto === null;
  const isLeaving = !open || isGone || joinedInto !== undefined;
  const [last, setLast] = useState(listed);
  if (listed && listed !== last && listed.account !== last?.account) setLast(listed);
  const entry = listed ?? (isLeaving ? last : undefined);

  const gone = useEffectEvent(onGone);
  useEffect(() => {
    if (open && isGone) gone();
  }, [open, isGone]);
  const moved = useEffectEvent(onMoved);
  useEffect(() => {
    if (open && joinedInto) moved(joinedInto);
  }, [open, joinedInto]);

  const [visit, setVisit] = useState<{step: Step}>(DETAILS);
  const {step} = visit;
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const done = () => setVisit((current) => (current === visit ? DETAILS : current));
  const body = () => {
    if (failure)
      return (
        <FailedLoad size='page' titleAs='h3' title="Couldn't load accounts" failure={failure} />
      );
    if (!bankConnections) return <AccountBones />;
    if (!entry && isLeaving) return null;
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
        return (
          <Overview
            entry={entry}
            coverage={accountCoverage(coverage, account)}
            besideSync={importedBesideSync(account, connections)}
            imports={imports}
            bankSync={bankSync}
            now={now}
            onImport={openImport}
            onOpenImport={(summary, event) => showImport({kind: 'summary', summary}, event)}
            onOpenTransaction={onOpenTransaction}
            onEdit={(part) => setVisit({step: part})}
          />
        );
      case 'name':
        return <NameStep account={account} connection={connection} footer={footer} onDone={done} />;
      case 'bank':
        return (
          <BankStep
            account={account}
            connection={connection}
            banks={ownerBanks(connections)}
            onDone={done}
          />
        );
      case 'balance':
        return <BalanceStep account={account} footer={footer} onDone={done} />;
    }
  };
  const saves = entry && (step === 'name' || step === 'balance');
  return children({
    title: TITLES[step],
    onBack: step === 'details' ? undefined : () => setVisit(DETAILS),
    footer: saves && <div ref={setFooter} className='w-full' />,
    children: (
      <StepMovement step={step} place={step === 'details' ? 0 : 1} className='flex flex-col'>
        {body()}
      </StepMovement>
    ),
  });
}

function AccountBones() {
  return (
    <div role='status' aria-label='Loading account'>
      <div aria-hidden>
        <IdentityBones />
        <PropertyGroup>
          {['w-32', 'w-20', 'w-24'].map((width) => (
            <PropertyRow key={width} loading label={<WordBone className={width} />} />
          ))}
        </PropertyGroup>
      </div>
    </div>
  );
}
