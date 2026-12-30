import {type BankAccount, type BankConnection, type BankImportSummary} from '@wisp/contracts';
import {type MouseEvent, type ReactNode, useLayoutEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {Figure} from '@/components/core/figure';
import {FailingLine} from '@/components/core/gives-way';
import {Identity} from '@/components/core/identity';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {Switch} from '@/components/core/switch';
import {RECONNECT_START_FAILED, useConnectBank} from '@/features/add-data/api/use-connect-bank';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {useUpdateBankAccount} from '@/features/banking/api/use-bank-account-settings';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {BankMark} from '@/features/banking/components/bank-mark';
import {accountBankName} from '@/features/banking/utils/account-bank-name';
import {
  type AccountCoverage,
  type AccountFreshness,
  PROBLEM_LOOK,
  accountFreshness,
  connectionProblems,
  restsOnCoverage,
  shortDate,
} from '@/features/banking/utils/account-freshness';
import type {AccountEntry} from '@/features/banking/utils/account-groups';
import {ADD_BALANCE} from '@/features/banking/utils/balance-copy';
import {formatAccountType} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {formatBankTransactionDate} from '@/features/banking/utils/formatters';
import type {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {dotted} from '@/utils/dotted';
import {offlineReason} from '@/utils/offline-reason';
import {placeSideScroll} from '@/utils/page-scroller';

import {useAccountTransactions} from '../../api/use-account-transactions';
import {accountDetail} from '../../utils/account-labels';
import {removalVerb} from '../../utils/connection-removal';
import {balanceText} from '../../utils/row-balance';
import {LineWords} from '../line-words';
import {problemLine} from '../problem-line';
import {useAccountChart} from '../use-account-chart';
import {AccountImports, RecentTransactions} from './account-lists';
import {JoinUndo} from './join-undo';
import {RemoveAccountDialog} from './remove-account-dialog';
import {RemoveConnectionDialog} from './remove-connection-dialog';

export type EditedPart = 'name' | 'bank' | 'balance';

export type AccountContext = {
  coverage: AccountCoverage | undefined;
  besideSync: boolean;
  imports: ReturnType<typeof useBankImports>;
  bankSync: boolean;
  now: number;
  onImport: (event: MouseEvent<HTMLElement>) => void;
  onOpenImport: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
};

export function Overview({
  entry,
  coverage,
  besideSync,
  imports,
  bankSync,
  now,
  onImport,
  onOpenImport,
  onEdit,
}: AccountContext & {
  entry: AccountEntry;
  onEdit: (part: EditedPart) => void;
}) {
  useLayoutEffect(placeSideScroll, []);
  const {account, connection} = entry;
  const isImported = isFileConnection(connection);
  const freshness = accountFreshness({
    connection,
    coveredThrough: coverage?.coveredThrough,
    now,
    bankSync,
    besideSync,
  });
  const bank = accountBankName(account);
  const name = useAccountName()(account);
  const artwork = useBankArtwork([account.bankName]);
  const transactions = useAccountTransactions(account.id);
  const importOn = imports.state === 'on';
  const importOff = imports.state === 'off';
  const own = imports.data?.filter(({accounts}) => accounts.some(({id}) => id === account.id));
  const importFailure = useHeldFailure(imports);
  const line = useAccountChart(entry, coverage?.coveredFrom);
  const balance = line.figure ?? balanceText(entry);
  return (
    <>
      <Identity
        mark={
          <BankMark
            size='identity'
            name={account.bankName}
            artwork={artwork(account.bankName, connection)}
          />
        }
        title={name}
        caption={dotted([bank, accountDetail(account, name)])}
        amount={
          <Figure size='figure' longest={line.longest ?? {text: balance}}>
            {balance}
          </Figure>
        }
      />
      <BankProblem
        connection={connection}
        freshness={freshness}
        others={connectionProblems(connection, now, bankSync).slice(0, -1)}
      />
      <JoinUndo account={account} />
      <div className='pb-4'>{line.chart}</div>
      <PropertyGroup>
        <PropertyRow data-opens='name' label='Name' value={name} onClick={() => onEdit('name')} />
        {isImported && !importOff && (
          <PropertyRow
            data-opens='balance'
            label='Balance'
            value={balanceSource(account)}
            onClick={() => onEdit('balance')}
          />
        )}
        {coverage?.knowledge === 'awaited' && restsOnCoverage(connection, bankSync) ? (
          <PropertyRow label='Status' loading />
        ) : (
          <PropertyRow label='Status' value={freshness ? <Status freshness={freshness} /> : '—'} />
        )}
        {!isImported && bankSync && (
          <PropertyRow
            label='Access until'
            value={
              connection.consentValidUntil
                ? formatBankTransactionDate(connection.consentValidUntil)
                : '—'
            }
          />
        )}
        <PropertyRow label='Type' value={formatAccountType(account.cashAccountType) ?? 'Account'} />
        {isImported ? (
          <PropertyRow
            data-opens='bank'
            label='Bank'
            value={account.bankName ?? 'Choose a bank'}
            onClick={() => onEdit('bank')}
          />
        ) : (
          <PropertyRow label='Bank' value={bank} />
        )}
        {account.maskedIdentifier && (
          <PropertyRow label='Number' value={account.maskedIdentifier} />
        )}
        <PropertyRow label='Currency' value={account.currency} />
      </PropertyGroup>
      <HideSwitch account={account} connection={connection} />
      <Removal entry={entry} imports={imports} transactions={transactions} />
      <RecentTransactions account={account} query={transactions} />
      {importOn && (isImported || !!own?.length) && (
        <AccountImports
          accountId={account.id}
          imports={own}
          failure={importFailure}
          isStale={isImported && freshness?.tone === 'warning'}
          onImport={onImport}
          onOpenImport={onOpenImport}
        />
      )}
    </>
  );
}

function balanceSource({
  currentBalanceAmount,
  balanceSource: source,
  balanceSourceDate,
}: BankAccount) {
  if (currentBalanceAmount === null) return ADD_BALANCE;
  const day = balanceSourceDate && shortDate(balanceSourceDate);
  if (source === 'stated') return day ? `Entered ${day}` : 'Entered by you';
  return day ? `From your statement of ${day}` : 'From your statements';
}

const Status = ({freshness: {tone, label, short = label}}: {freshness: AccountFreshness}) => (
  <span className={PROBLEM_LOOK[tone]}>{short}</span>
);

type BankProblemProps = {
  connection: BankConnection;
  freshness: AccountFreshness | null;
  others: AccountFreshness[];
};

function BankProblem({connection, freshness, others}: BankProblemProps) {
  if (!freshness?.detail) return null;
  const words = (
    <div className='flex flex-col gap-1.5'>
      {[...others, freshness].map((problem) => (
        <LineWords key={problem.label} {...problemLine(problem)} />
      ))}
    </div>
  );
  if (freshness.action !== 'reconnect') return <div className='pb-4'>{words}</div>;
  return <Reconnect connection={connection}>{words}</Reconnect>;
}

function Reconnect({connection, children}: {connection: BankConnection; children: ReactNode}) {
  const {reconnect, isStarting} = useConnectBank();
  const online = useIsOnline();
  const failure = useFailureInPlace(RECONNECT_START_FAILED);
  return (
    <div className='flex flex-col gap-1.5 pb-4'>
      <FailingLine failure={failure.inPlace}>{children}</FailingLine>
      <Button
        variant='primary'
        busy={isStarting}
        busyLabel='Starting…'
        whyOff={online ? undefined : offlineReason('reconnect')}
        onClick={() => void reconnect(connection, failure.attempt())}
      >
        {failure.failed ? 'Try again' : 'Reconnect'}
      </Button>
    </div>
  );
}

const OFFLINE = offlineReason('save');
const HIDE_FAILED = "Couldn't hide it. Try again.";
const SHOW_FAILED = "Couldn't show it. Try again.";

function HideSwitch({account, connection}: {account: BankAccount; connection: BankConnection}) {
  const online = useIsOnline();
  const {updateBankAccount, isPending, variables} = useUpdateBankAccount({failsInPlace: true});
  const failure = useFailureInPlace([HIDE_FAILED, SHOW_FAILED]);
  const change = async (isHidden: boolean) => {
    const report = failure.attempt(isHidden ? HIDE_FAILED : SHOW_FAILED);
    try {
      await updateBankAccount({connectionId: connection.id, accountId: account.id, isHidden});
    } catch (error) {
      report(error);
    }
  };
  return (
    <Switch
      label='Hide from lists'
      detail='And from every total'
      lineRoom={OFFLINE}
      checked={isPending ? !!variables?.isHidden : account.isHidden}
      saving={isPending}
      whyOff={online || isPending ? undefined : OFFLINE}
      failure={failure.inPlace}
      onCheckedChange={(isHidden) => void change(isHidden)}
    />
  );
}

function Removal({
  entry: {account, connection},
  imports,
  transactions,
}: {
  entry: AccountEntry;
  imports: ReturnType<typeof useBankImports>;
  transactions: ReturnType<typeof useAccountTransactions>;
}) {
  const [isAsking, setIsAsking] = useState(false);
  const [asked, setAsked] = useState(connection);
  const isStillAsked =
    asked.id === connection.id && isFileConnection(asked) === isFileConnection(connection);
  const question = {
    connection: isStillAsked ? connection : asked,
    open: isAsking && isStillAsked,
    onOpenChange: setIsAsking,
  };
  return (
    <div className='flex border-b border-rule py-1.5'>
      <Button
        variant='text'
        tone='negative'
        className='wrap-anywhere'
        onClick={() => {
          setAsked(connection);
          setIsAsking(true);
        }}
      >
        {isFileConnection(connection)
          ? 'Delete account'
          : `${removalVerb(connection)} ${connection.aspspName}`}
      </Button>
      {isFileConnection(question.connection) ? (
        <RemoveAccountDialog
          account={account}
          imports={imports}
          transactions={transactions}
          {...question}
        />
      ) : (
        <RemoveConnectionDialog {...question} />
      )}
    </div>
  );
}
