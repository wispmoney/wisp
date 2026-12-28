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
import {HttpError, SessionChangedError, errorCode} from '@/utils/api';
import {countLabel} from '@/utils/count-label';
import {signedAmount} from '@/utils/format-currency';

import {
  useAddNeverSentRows,
  useBankImportNeverSentRows,
  useFindAddedNeverSentRows,
} from '../api/use-bank-import-never-sent-rows';
import {
  NEVER_SENT_COPY,
  type NeverSentGroup,
  firstRowsOf,
  neverSentCount,
  neverSentGroups,
  neverSentRowTitle,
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
  const loadFailure = useHeldFailure(read);
  const {addNeverSentRows} = useAddNeverSentRows();
  const findAddedRows = useFindAddedNeverSentRows(summary.id);
  const isHere = useMounted();
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [isAdding, setIsAdding] = useState(false);
  const rows = read.data?.filter((row) => row.kind === kind && !gone.has(row.id));
  const count = rows?.length ?? neverSentCount(summary, kind);
  const [most] = useState(count);
  const failure = useFailureInPlace(copy.failed(most));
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
    setIsAdding(true);
    try {
      await addNeverSentRows({
        importId: summary.id,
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
      const isGone = error instanceof HttpError && error.status === 404;
      const listed = rows!.map(({id}) => id);
      const addedElsewhere = isGone ? [] : await findAddedRows(listed);
      for (const id of addedElsewhere) landed.add(id);
      const missed = ticked.filter((id) => !landed.has(id)).length;
      if (missed > 0) {
        setGone(new Set([...gone, ...landed]));
        return report(error, {said: copy.failed(missed)});
      }
    } finally {
      setIsAdding(false);
    }
    notice(copy.added(ticked.length));
    if (rows!.some(({id}) => !landed.has(id))) setGone(new Set([...gone, ...landed]));
    else if (isHere.current) onDone();
  };

  return (
    <ImportFrame
      title={copy.title(count)}
      description={copy.intro(count)}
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
              failed={failure.failed}
              onClick={() => void add()}
            >
              {ticked.length === 0 ? 'Tick a transaction first' : copy.add(ticked.length)}
            </Button>
            <div className='w-full text-center text-detail text-balance text-ink-quiet'>
              <FailingLine failure={failure.inPlace}>{null}</FailingLine>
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
              title={neverSentRowTitle(row)}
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
