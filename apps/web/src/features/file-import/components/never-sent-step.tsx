import {
  BANK_IMPORT_REQUEST_ERROR_COPY,
  type BankImportNeverSentKind,
  type BankImportNeverSentRow,
  type BankImportSummary,
} from '@wisp/contracts';
import {CheckCheck} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {FailingLine} from '@/components/core/gives-way';
import {LoadedListEnd} from '@/components/core/list-end';
import {ListRoom} from '@/components/core/list-room';
import {notice} from '@/components/core/notice';
import {RowCheckbox, RowCheckboxBones} from '@/components/core/row';
import {StateBlock} from '@/components/core/state-block';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useGrownList} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useMounted} from '@/hooks/use-mounted';
import {SessionChangedError, errorCode} from '@/utils/api';
import {countLabel} from '@/utils/count-label';
import {signedAmount} from '@/utils/format-currency';

import {
  useAddNeverSentRows,
  useBankImportNeverSentRows,
  useIsAddingNeverSentRows,
} from '../api/use-bank-import-never-sent-rows';
import {
  NEVER_SENT_COPY,
  type NeverSentGroup,
  firstRowsOf,
  neverSentCount,
  neverSentGroups,
  neverSentRowTitle,
  rowsOfKind,
} from '../utils/never-sent-rows';
import {ImportFrame} from './import-frame';

const FIRST_BONES = 16;

export function NeverSentStep({
  summary,
  kind,
  onDone,
}: {
  summary: BankImportSummary;
  kind: BankImportNeverSentKind;
  onDone: () => void;
}) {
  const copy = NEVER_SENT_COPY[kind];
  const read = useBankImportNeverSentRows(summary.id);
  const {addNeverSentRows, rowsOnServer} = useAddNeverSentRows(summary.id);
  const isAddingAnywhere = useIsAddingNeverSentRows(summary.id);
  const isHere = useMounted();
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [held, setHeld] = useState<BankImportNeverSentRow[]>();
  const isAdding = held !== undefined || isAddingAnywhere;
  const listed = read.data && rowsOfKind(read.data, kind);
  const isUnconfirmed = listed?.length === 0 && read.isStale;
  const rows = held ?? (isUnconfirmed ? undefined : listed);
  const {isError, error, fetchStatus, isPlaceholderData, refetch} = read;
  const loadFailure = useHeldFailure(
    {data: rows, isError, error, fetchStatus, isPlaceholderData, refetch},
    {countsFailedRefresh: true},
  );
  const [atFirst] = useState(neverSentCount(summary, kind));
  const count = rows?.length ?? (neverSentCount(summary, kind) || atFirst);
  const failure = useFailureInPlace(copy.failed(atFirst));
  const {count: shown, showMore} = useGrownList(`${kind} ${summary.id}`);

  if (rows?.length === 0)
    return (
      <ImportFrame
        title={copy.noneLeft}
        body={<StateBlock icon={<CheckCheck />} title='All of them are in Wisp' />}
        foot={<Button onClick={onDone}>Back to the import</Button>}
      />
    );

  const ticked = rows?.filter(({id}) => marked.has(id)).map(({id}) => id) ?? [];
  const hasFailed = failure.failed && ticked.length > 0;
  const tick = (some: readonly BankImportNeverSentRow[], on: boolean) => {
    failure.giveWay();
    const next = new Set(marked);
    for (const {id} of some) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setMarked(next);
  };

  const add = async () => {
    const report = failure.attempt();
    const landed = new Set<string>();
    setHeld(rows);
    try {
      await addNeverSentRows({
        rowIds: ticked,
        onAdded: (ids) => ids.forEach((id) => landed.add(id)),
      });
    } catch (error) {
      if (errorCode(error, ['import_not_found'])) {
        const {title, description} = BANK_IMPORT_REQUEST_ERROR_COPY.import_not_found;
        notice.failure(title, {description, id: `bank-import-gone-${summary.id}`});
        return;
      }
      if (error instanceof SessionChangedError) return;
      const onServer = rowsOnServer();
      const open = new Set(onServer?.map(({id}) => id) ?? ticked);
      const missed = ticked.filter((id) => !landed.has(id) && open.has(id)).length;
      if (missed > 0)
        return report(error, {said: copy.failed(missed), outcomeRead: onServer !== undefined});
    } finally {
      setHeld(undefined);
    }
    notice(copy.added(ticked.length));
    const left = rowsOnServer();
    if (left && rowsOfKind(left, kind).length === 0 && isHere.current) onDone();
  };

  return (
    <ImportFrame
      title={copy.title(count)}
      description={copy.intro(count)}
      room={[{title: copy.title(atFirst), intro: copy.intro(atFirst)}]}
      body={
        loadFailure ? (
          <FailedLoad title="Couldn't load these transactions" failure={loadFailure} />
        ) : (
          <ListRoom label={copy.title(count)}>
            {rows ? (
              <>
                <ul aria-label={copy.title(count)} className='divide-y divide-rule'>
                  {firstRowsOf(neverSentGroups(rows), shown).map((part) => (
                    <GroupRows
                      key={part.group.key}
                      {...part}
                      marked={marked}
                      busy={isAdding}
                      onTick={tick}
                    />
                  ))}
                </ul>
                <LoadedListEnd shown={shown} total={rows.length} onMore={showMore} />
              </>
            ) : (
              <div role='status' aria-label='Loading transactions'>
                <RowCheckboxBones count={Math.min(FIRST_BONES, count)} />
              </div>
            )}
          </ListRoom>
        )
      }
      foot={
        !loadFailure && (
          <>
            <Button
              locked={ticked.length === 0}
              busy={isAdding}
              busyLabel={copy.adding}
              failed={hasFailed}
              onClick={() => void add()}
            >
              {ticked.length === 0 ? 'Tick a transaction first' : copy.add(ticked.length)}
            </Button>
            <div className='w-full text-center text-detail text-balance text-ink-quiet'>
              <FailingLine
                failure={hasFailed ? failure.inPlace : {...failure.inPlace, text: undefined}}
              >
                {null}
              </FailingLine>
            </div>
          </>
        )
      }
    />
  );
}

function GroupRows({
  group,
  rows,
  marked,
  busy,
  onTick,
}: {
  group: NeverSentGroup;
  rows: readonly BankImportNeverSentRow[];
  marked: ReadonlySet<string>;
  busy: boolean;
  onTick: (rows: readonly BankImportNeverSentRow[], on: boolean) => void;
}) {
  const isGroup = group.rows.length > 1;
  const count = group.rows.filter(({id}) => marked.has(id)).length;
  return (
    <>
      {isGroup && (
        <li>
          <RowCheckbox
            checked={count === group.rows.length}
            mixed={count > 0 && count < group.rows.length}
            busy={busy}
            title={group.label}
            detail={countLabel(group.rows.length, 'transaction')}
            onCheckedChange={(on) => onTick(group.rows, on)}
          />
        </li>
      )}
      {rows.map((row) => {
        const {amount, currency, bookingDate, valueDate} = row.row;
        return (
          <li key={row.id}>
            <RowCheckbox
              isPartOfAbove={isGroup}
              checked={marked.has(row.id)}
              busy={busy}
              title={neverSentRowTitle(row, group)}
              detail={formatBankTransactionCompactDate(bookingDate ?? valueDate)}
              value={signedAmount(Number(amount), currency)}
              incoming={Number(amount) > 0}
              onCheckedChange={(on) => onTick([row], on)}
            />
          </li>
        );
      })}
    </>
  );
}
