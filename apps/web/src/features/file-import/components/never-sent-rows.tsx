import {
  BANK_IMPORT_REQUEST_ERROR_COPY,
  type BankImportNeverSentKind,
  type BankImportNeverSentRow,
  type BankImportSummary,
} from '@wisp/contracts';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Fold} from '@/components/core/fold';
import {type FailureInPlace, GivesWay} from '@/components/core/gives-way';
import {KeepsRoom} from '@/components/core/keeps-room';
import {LoadedListEnd} from '@/components/core/list-end';
import {notice} from '@/components/core/notice';
import {RowBones} from '@/components/core/row-bones';
import {HOLDS_FOCUS} from '@/components/core/text-look';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useGrownList} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {HttpError, SessionChangedError, errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';
import {countLabel} from '@/utils/count-label';
import {formatCurrency} from '@/utils/format-currency';
import {saveFailureTexts} from '@/utils/save-failure';

import {
  useAddNeverSentRows,
  useBankImportNeverSentRows,
  useFindAddedNeverSentRows,
} from '../api/use-bank-import-never-sent-rows';
import {formatCount} from '../utils/import-format';
import {
  NEVER_SENT_COPY,
  type NeverSentGroup,
  firstRowsOf,
  neverSentCount,
  neverSentGroups,
  neverSentRowTitle,
} from '../utils/never-sent-rows';

type Kind = {
  summary: BankImportSummary;
  kind: BankImportNeverSentKind;
  added: ReadonlySet<string>;
  onAdded: (ids: readonly string[]) => void;
};

function countLine(
  count: number,
  groups: number,
  {noun, line}: (typeof NEVER_SENT_COPY)[Kind['kind']],
) {
  if (count === 0) return line(0);
  const words = `${countLabel(count, noun)} in ${countLabel(groups, 'group')}`;
  return groups > 1 ? `${words}, largest first` : words;
}

function failedRoom(
  {failed}: (typeof NEVER_SENT_COPY)[Kind['kind']],
  count: number,
): FailureInPlace['room'] {
  const room = saveFailureTexts(`${failed(count)}. Try again.`);
  return count === 1 ? room : [...room, `${failed(1)}. Try again.`];
}

type Asked = {ids: readonly string[]; actionId: string};
type FailedAdd = {actionId: string; text: string};

export function NeverSentRows({onOpened, ...list}: Kind & {onOpened: () => void}) {
  const {summary, kind} = list;
  const [open, setOpen] = useState(false);
  const [wasOpened, setWasOpened] = useState(false);
  const count = neverSentCount(summary, kind);
  if (count === 0 && !wasOpened) return null;
  const change = (next: boolean) => {
    setOpen(next);
    setWasOpened(true);
    onOpened();
  };
  return (
    <Fold title={NEVER_SENT_COPY[kind].line(count)} shown={open} onShownChange={change}>
      <NeverSentList {...list} />
    </Fold>
  );
}

function NeverSentList({summary, kind, added, onAdded}: Kind) {
  const copy = NEVER_SENT_COPY[kind];
  const read = useBankImportNeverSentRows(summary.id);
  const loadFailure = useHeldFailure(read);
  const {addNeverSentRows} = useAddNeverSentRows();
  const findAddedRows = useFindAddedNeverSentRows(summary.id);
  const [adding, setAdding] = useState<Asked | null>(null);
  const [askedLast, setAskedLast] = useState<string>();
  const failure = useFailureInPlace(`${copy.failed(1)}. Try again.`);
  const {text} = failure.inPlace;
  const failed = askedLast && text ? {actionId: askedLast, text} : null;
  const {count: shown, showMore} = useGrownList(`${kind} ${summary.id}`);

  if (loadFailure) return <FailedLoad title="Couldn't load these rows" failure={loadFailure} />;
  if (!read.data)
    return (
      <div role='status'>
        <span className='sr-only'>{copy.loading}</span>
        <RowBones count={Math.min(neverSentCount(summary, kind), 4) || 1} />
      </div>
    );

  const add = async (asked: Asked) => {
    setAdding(asked);
    setAskedLast(asked.actionId);
    const report = failure.attempt();
    const landed = new Set<string>();
    try {
      await addNeverSentRows({
        importId: summary.id,
        rowIds: [...asked.ids],
        onAdded: (chunk) => {
          for (const id of chunk) landed.add(id);
          onAdded(chunk);
        },
      });
    } catch (error) {
      if (errorCode(error, ['import_not_found'])) {
        const {title, description} = BANK_IMPORT_REQUEST_ERROR_COPY.import_not_found;
        notice.failure(title, {description, id: `bank-import-gone-${summary.id}`});
        return;
      }
      if (error instanceof SessionChangedError) return;
      const isGone = error instanceof HttpError && error.status === 404;
      const addedElsewhere = isGone ? [] : await findAddedRows();
      onAdded(addedElsewhere);
      for (const id of addedElsewhere) landed.add(id);
      const missed = asked.ids.filter((id) => !landed.has(id)).length;
      if (missed > 0) report(error, {said: `${copy.failed(missed)}. Try again.`});
    } finally {
      setAdding(null);
    }
  };

  const rows = read.data.filter((row) => row.kind === kind);
  const groups = neverSentGroups(rows);
  const groupsLeft = groups.filter((group) => group.rows.some(({id}) => !added.has(id)));
  // WebKit: lays out border-box grids nested in each other again and again, so a long list freezes the page.
  return (
    <div className='pb-3.5 font-text'>
      <p className='pb-2 text-copy text-balance text-ink-quiet'>{copy.intro}</p>
      {groups.length > 1 && (
        <p className='pb-2 text-detail text-ink-quiet tabular-nums'>
          {countLine(neverSentCount(summary, kind), groupsLeft.length, copy)}
        </p>
      )}
      <ul aria-label={copy.list} className='flex flex-col'>
        {firstRowsOf(groups, shown).map(({group, rows: shownRows}) => (
          <Group
            key={group.key}
            kind={kind}
            group={group}
            rows={shownRows}
            added={added}
            adding={adding}
            failed={failed}
            onAdd={(asked) => void add(asked)}
          />
        ))}
      </ul>
      <LoadedListEnd shown={shown} total={rows.length} onMore={showMore} />
    </div>
  );
}

type Adding = {
  adding: Asked | null;
  failed: FailedAdd | null;
  onAdd: (asked: Asked) => void;
};

function AddButton({
  actionId,
  ids,
  words,
  label,
  adding,
  failed,
  onAdd,
  kind,
}: Adding & {
  actionId: string;
  ids: readonly string[];
  words: string;
  label: string;
  kind: BankImportNeverSentKind;
}) {
  const isAdding = adding?.actionId === actionId;
  const hasFailed = failed?.actionId === actionId;
  const name = hasFailed ? `Try again: ${label}` : label;
  return (
    <Button
      variant='text'
      className='shrink-0'
      busy={isAdding}
      busyLabel={NEVER_SENT_COPY[kind].adding}
      failed={hasFailed}
      locked={adding !== null && !isAdding}
      aria-label={isAdding ? undefined : name}
      onClick={() => onAdd({ids, actionId})}
    >
      {words}
    </Button>
  );
}

const groupId = ({key}: NeverSentGroup) => `group:${key}`;

function Group({
  kind,
  group,
  rows,
  added,
  ...adds
}: Adding & {
  kind: BankImportNeverSentKind;
  group: NeverSentGroup;
  rows: readonly BankImportNeverSentRow[];
  added: ReadonlySet<string>;
}) {
  const copy = NEVER_SENT_COPY[kind];
  const label = useRef<HTMLSpanElement>(null);
  const actionId = groupId(group);
  const isAdding = adds.adding?.actionId === actionId;
  const left = group.rows.filter(({id}) => !added.has(id)).map(({id}) => id);
  const ids = isAdding ? adds.adding!.ids : left;
  const words = `${copy.add} ${formatCount(ids.length)}`;
  const failure =
    left.length > 0 && adds.failed?.actionId === actionId ? adds.failed.text : undefined;
  return (
    <li className='flex flex-col border-t border-rule pt-3 pb-1'>
      <div className='flex items-center gap-3'>
        <span className='min-w-0 flex-1'>
          <span
            ref={label}
            tabIndex={-1}
            className={cn(HOLDS_FOCUS, 'block text-nav-title wrap-anywhere text-ink')}
          >
            {group.label}
          </span>
          <span className='mt-0.5 block text-detail text-ink-quiet'>
            <GivesWay failure={{text: failure, room: failedRoom(copy, group.rows.length)}}>
              {countLabel(group.rows.length, copy.noun)}
            </GivesWay>
          </span>
        </span>
        {group.rows.length > 1 && (
          <KeepsRoom gone={ids.length < 2 && !isAdding && !failure} returnTo={label}>
            <AddButton
              {...adds}
              kind={kind}
              actionId={actionId}
              ids={ids}
              words={words}
              label={`${words} from ${group.label}`}
            />
          </KeepsRoom>
        )}
      </div>
      <ul className='flex flex-col'>
        {rows.map((row) => (
          <NeverSentRow
            key={row.id}
            {...adds}
            kind={kind}
            row={row}
            groupLabel={group.label}
            isAdded={added.has(row.id)}
          />
        ))}
      </ul>
    </li>
  );
}

function NeverSentRow({
  kind,
  row,
  groupLabel,
  isAdded,
  ...adds
}: Adding & {
  kind: BankImportNeverSentKind;
  row: BankImportNeverSentRow;
  groupLabel: string;
  isAdded: boolean;
}) {
  const copy = NEVER_SENT_COPY[kind];
  const title = neverSentRowTitle(row);
  const date = formatBankTransactionCompactDate(row.row.bookingDate ?? row.row.valueDate);
  const isSameAsGroup = title.toLocaleLowerCase() === groupLabel.toLocaleLowerCase();
  const failure = !isAdded && adds.failed?.actionId === row.id ? adds.failed.text : undefined;
  const line = {text: failure, room: failedRoom(copy, 1)};
  const payment = (
    <span className='flex flex-wrap items-baseline justify-between gap-x-4'>
      <span className='min-w-0 text-copy wrap-anywhere text-ink'>
        {isSameAsGroup ? date : title}
      </span>
      <span className='text-copy whitespace-nowrap text-ink tabular-nums'>
        {formatCurrency(Number(row.row.amount), row.row.currency)}
      </span>
    </span>
  );
  return (
    <li className='flex items-center gap-3 py-1.5'>
      <span className='min-w-0 flex-1'>
        {isSameAsGroup ? (
          <GivesWay failure={line}>{payment}</GivesWay>
        ) : (
          <>
            {payment}
            <span className='block text-detail text-ink-quiet'>
              <GivesWay failure={line}>{date}</GivesWay>
            </span>
          </>
        )}
      </span>
      <KeepsRoom gone={isAdded} instead={copy.added}>
        <AddButton
          {...adds}
          kind={kind}
          actionId={row.id}
          ids={[row.id]}
          words={copy.add}
          label={`${copy.add} ${title} on ${date}`}
        />
      </KeepsRoom>
    </li>
  );
}
