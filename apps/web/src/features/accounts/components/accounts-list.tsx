import type {BankAccountJoinCandidate, BankConnection} from '@wisp/contracts';
import {Clock3, EyeOff} from 'lucide-react';
import {type ComponentProps, type ReactNode, type Ref, useState} from 'react';

import {FigureRoom} from '@/components/core/figure';
import {Fold} from '@/components/core/fold';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {OpenMessage} from '@/components/core/open-message';
import {RowBones} from '@/components/core/row-bones';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {AllHiddenMessage} from '@/features/banking/components/all-hidden-message';
import {useHasLine} from '@/features/banking/hooks/use-has-line';
import {accountFreshness, connectionProblem} from '@/features/banking/utils/account-freshness';
import {
  type AccountEntry,
  accountBalance,
  groupAccounts,
} from '@/features/banking/utils/account-groups';
import {
  isConnectedBank,
  isFileConnection,
  isReauthorizationRequired,
} from '@/features/banking/utils/bank-sync-status';
import {failedFirstFetch} from '@/features/banking/utils/first-fetch';
import {longestOf} from '@/utils/figure-text';

import {useImportHistory} from '../hooks/use-import-history';
import {countedAccounts, hasLineOf} from '../utils/balance-readings';
import {shownAccounts} from '../utils/missing-total';
import {balanceText} from '../utils/row-balance';
import {TotalSection} from './account-charts';
import {AccountRow} from './account-row';
import {ATTENTION_ID} from './accounts-title';
import {BankHeading, BankSection, type ListProps} from './bank-section';
import {ImportHistoryRow} from './import-history-row';

type LineOfTotal = Pick<ComponentProps<typeof TotalSection>, 'range' | 'onRange' | 'pickedDay'>;

export function AccountsList({
  connections,
  isPending,
  isAsking,
  recalculating,
  bankFailure,
  isFailureNamed,
  hasNothingYet,
  candidates,
  awaitsCoverage,
  line,
  totalRef,
  mix,
  ...list
}: Omit<ListProps, 'artwork'> & {
  connections: BankConnection[];
  isPending: boolean;
  isAsking: boolean;
  recalculating: boolean;
  bankFailure: ReactNode;
  isFailureNamed: boolean;
  hasNothingYet: boolean;
  candidates: BankAccountJoinCandidate[];
  awaitsCoverage: boolean;
  line: LineOfTotal;
  totalRef?: Ref<HTMLDivElement>;
  mix: ReactNode;
}) {
  const {bankSync, now} = list;
  const history = useImportHistory();
  const [isHistoryLate, setHistoryLate] = useState(false);
  if (mix && history.mayAppear && !isHistoryLate) setHistoryLate(true);
  const historyRow = history.isShown && <ImportHistoryRow toReview={history.toReview} />;
  const artwork = useBankArtwork(
    connections.flatMap((connection) =>
      isFileConnection(connection)
        ? connection.bankAccounts.map(({bankName}) => bankName)
        : [connection.aspspName],
    ),
  );

  const {groups, total, hidden} = groupAccounts(connections, now, bankSync);
  const shown = shownAccounts(connections);
  const isAllHidden = shown.length === 0 && hidden.length > 0;
  const hasTotal = !hasNothingYet && !isAllHidden && (!isAsking || total !== null);
  const mayHaveLine = hasTotal && shown.length > 0;
  const isLineLikely =
    total !== null &&
    shown.some(({account}) => accountBalance(account) && list.coveredThrough(account.id) !== null);
  const lineFound = useHasLine({
    isAsked: !isPending && mayHaveLine && (isAsking || !isLineLikely),
    hasLineIn: (all) => hasLineOf(all, countedAccounts(shown)),
  });
  const hasLine = lineFound ?? (isLineLikely || undefined);

  const isLineKnown = !isPending && hasLine !== undefined;
  const [isDrawn, setDrawn] = useState(isLineKnown);
  if (isLineKnown && !isDrawn) setDrawn(true);

  if (isPending || (!isLineKnown && !isDrawn))
    return (
      <div className='only-bones'>
        <AccountsBones {...line} />
      </div>
    );

  const synced = connections.filter((connection) => !isFileConnection(connection));
  const asksToReconnect =
    bankSync &&
    !(isFailureNamed && synced.every(failedFirstFetch)) &&
    synced.length > 0 &&
    synced.every(
      (connection) => isReauthorizationRequired(connection) || !isConnectedBank(connection),
    );
  const firstTroubled = groups.find(
    (group) => group.connection && connectionProblem(group.connection, now, bankSync),
  );
  const listed = [...groups.flatMap(({accounts}) => accounts), ...hidden];

  const frame = {
    sweeps: recalculating,
    hasTotal,
    message: isAllHidden && !hasNothingYet && !isAsking && <AllHiddenMessage page='accounts' />,
    hasLine: mayHaveLine && hasLine === true,
    connections,
    total: recalculating ? (total ?? undefined) : total,
    figureRef: totalRef,
    ...line,
  };
  if (awaitsCoverage)
    return (
      <AccountsFrame {...frame}>
        <BankBones />
      </AccountsFrame>
    );

  return (
    <AccountsFrame {...frame}>
      {bankFailure && <div className='mt-6'>{bankFailure}</div>}
      {asksToReconnect && (
        <OpenMessage
          icon={<Clock3 aria-hidden />}
          title={
            synced.length === 1
              ? 'Reconnect your bank to sync it again.'
              : 'Reconnect your banks to sync them again.'
          }
          className='mt-6'
        />
      )}
      <FigureRoom
        as='column'
        longest={longestOf(listed.map((entry) => ({text: balanceText(entry)})))}
        className='mt-6 flex flex-col gap-2.75'
      >
        {groups.map((group) => (
          <BankSection
            key={group.key}
            {...list}
            group={group}
            id={group === firstTroubled ? ATTENTION_ID : undefined}
            artwork={artwork}
            candidates={candidates.filter(
              ({syncedConnectionId}) => syncedConnectionId === group.connection?.id,
            )}
          />
        ))}
        {hidden.length > 0 && (
          <HiddenAccounts {...list} hidden={hidden} isAllHidden={isAllHidden} artwork={artwork} />
        )}
        {!isHistoryLate && historyRow}
      </FigureRoom>
      {mix && <div className='mt-6'>{mix}</div>}
      {isHistoryLate && historyRow && <div className='mt-6'>{historyRow}</div>}
    </AccountsFrame>
  );
}

function HiddenAccounts({
  hidden,
  isAllHidden,
  artwork,
  openId,
  onOpen,
  coveredThrough,
  bankSync,
  now,
}: ListProps & {hidden: AccountEntry[]; isAllHidden: boolean}) {
  const [isShown, setShown] = useState(isAllHidden);
  const [wasAllHidden, setWasAllHidden] = useState(isAllHidden);
  if (isAllHidden !== wasAllHidden) {
    setWasAllHidden(isAllHidden);
    if (isAllHidden) setShown(true);
  }
  const [openHere, setOpenHere] = useState<string>();
  const openNow = hidden.find(({account}) => account.id === openId)?.account.id;
  if (openNow !== openHere) {
    setOpenHere(openNow);
    if (openNow) setShown(true);
  }
  const freshness = ({account, connection}: AccountEntry) =>
    isFileConnection(connection)
      ? accountFreshness({
          connection,
          coveredThrough: coveredThrough(account.id),
          now,
          bankSync,
          besideSync: true,
        })
      : null;
  return (
    <div>
      <Fold
        title={
          <span className='flex items-center gap-2 [&_svg]:size-4.25 [&_svg]:icon-stroke'>
            <EyeOff aria-hidden />
            Hidden accounts · {hidden.length}
          </span>
        }
        shown={isShown}
        onShownChange={setShown}
      >
        <ul aria-label='Hidden accounts' className='[&_button]:scroll-below-group'>
          {hidden.map((entry) => (
            <AccountRow
              key={entry.account.id}
              entry={entry}
              freshness={freshness(entry)}
              isOpen={openId === entry.account.id}
              onOpen={onOpen}
              bank={{artwork: artwork(entry.account.bankName, entry.connection)}}
            />
          ))}
        </ul>
      </Fold>
    </div>
  );
}

function AccountsFrame({
  sweeps = false,
  hasTotal = true,
  message,
  children,
  ...total
}: ComponentProps<typeof TotalSection> & {
  sweeps?: boolean;
  hasTotal?: boolean;
  message?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-sweeps={sweeps || undefined}>
      {hasTotal ? <TotalSection {...total} /> : message}
      {children}
    </div>
  );
}

export function AccountsBones(line: LineOfTotal) {
  return (
    <AccountsFrame connections={undefined} total={undefined} {...line}>
      <BankBones />
    </AccountsFrame>
  );
}

function BankBones() {
  return (
    <div role='status' aria-label='Loading accounts' className='visible mt-6'>
      <div aria-hidden>
        <BankHeading
          mark={<LineBone className='size-bank-mark' />}
          name={<WordBone className='w-32' />}
          detail={<WordBone className='w-24' />}
          value={<WordBone words={ACCOUNT_WORDS[0].value} />}
        />
        <RowBones count={2} rows={ACCOUNT_WORDS} />
      </div>
    </div>
  );
}

const ACCOUNT_WORDS = [
  {title: 'Example account', detail: 'Current account · ••4300', value: '€1,000.00'},
];
