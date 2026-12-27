import {
  BANK_IMPORT_REQUEST_ERROR_COPY,
  type BankImportNeverSentKind,
  type BankImportNeverSentRow,
  type BankImportSummary,
} from '@wisp/contracts';
import {type ReactNode, useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Fold} from '@/components/core/fold';
import {GivesWay} from '@/components/core/gives-way';
import {LoadedListEnd} from '@/components/core/list-end';
import {notice} from '@/components/core/notice';
import {RowBones} from '@/components/core/row-bones';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {useFailureReport} from '@/hooks/use-failure-report';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {HttpError, SessionChangedError, errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {
  useAddNeverSentRows,
  useBankImportNeverSentRows,
  useFindAddedNeverSentRows,
} from '../api/use-bank-import-never-sent-rows';
import {formatCount, plural} from '../utils/import-format';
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
  const words = `${plural(count, noun)} in ${plural(groups, 'group')}`;
  return groups > 1 ? `${words}, largest first` : words;
}

type Asked = {ids: readonly string[]; by: string};
type FailedAdd = {by: string; text: string};

export function NeverSentRows(props: Kind) {
  const {summary, kind} = props;
  const [open, setOpen] = useState(false);
  const count = neverSentCount(summary, kind);
  if (count === 0 && !open) return null;
  return (
    <Fold title={NEVER_SENT_COPY[kind].line(count)} shown={open} onShownChange={setOpen}>
      <NeverSentList {...props} />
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
  const failure = useFailureReport(`${copy.failed(1)}. Try again.`);
  const {trackShown} = failure;
  useEffect(() => trackShown(true), [trackShown]);
  const {text} = failure.inPlace;
  const failed = askedLast && text ? {by: askedLast, text} : null;
  const [shown, setShown] = useState(ROWS_AT_ONCE);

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
    setAskedLast(asked.by);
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
      report(error, {said: `${copy.failed(asked.ids.length - landed.size)}. Try again.`});
      if (error instanceof SessionChangedError) return;
      if (!(error instanceof HttpError && error.status === 404)) void findAddedRows().then(onAdded);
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
      <p className='pb-2 text-copy text-pretty text-ink-quiet'>{copy.intro}</p>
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
      <LoadedListEnd
        shown={shown}
        total={rows.length}
        onMore={() => setShown(shown + ROWS_AT_ONCE)}
      />
    </div>
  );
}

type Adding = {
  adding: Asked | null;
  failed: FailedAdd | null;
  onAdd: (asked: Asked) => void;
};

function AddButton({
  by,
  ids,
  words,
  label,
  adding,
  failed,
  onAdd,
  kind,
}: Adding & {
  by: string;
  ids: readonly string[];
  words: string;
  label: string;
  kind: BankImportNeverSentKind;
}) {
  const isAdding = adding?.by === by;
  const hasFailed = failed?.by === by;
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
      onClick={() => onAdd({ids, by})}
    >
      {words}
    </Button>
  );
}

function KeepsRoom({
  gone,
  instead,
  children,
}: {
  gone: boolean;
  instead?: string;
  children: ReactNode;
}) {
  return (
    <span className='relative shrink-0'>
      <span aria-hidden={gone || undefined} inert={gone} className={cn(gone && 'invisible')}>
        {children}
      </span>
      {gone && instead && (
        <span
          role='status'
          className='absolute inset-y-0 right-0 flex items-center text-detail whitespace-nowrap text-ink-quiet'
        >
          {instead}
        </span>
      )}
    </span>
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
  const by = groupId(group);
  const isAdding = adds.adding?.by === by;
  const left = group.rows.filter(({id}) => !added.has(id)).map(({id}) => id);
  const ids = isAdding ? adds.adding!.ids : left;
  const words = `${copy.add} ${formatCount(ids.length)}`;
  const failure = left.length > 0 && adds.failed?.by === by ? adds.failed.text : undefined;
  return (
    <li className='flex flex-col border-t border-rule pt-3 pb-1'>
      <div className='flex items-center gap-3'>
        <span className='min-w-0 flex-1'>
          <span className='block text-nav-title wrap-anywhere text-ink'>{group.label}</span>
          <span className='mt-0.5 block text-detail text-ink-quiet'>
            <GivesWay failure={{text: failure}}>{plural(group.rows.length, copy.noun)}</GivesWay>
          </span>
        </span>
        {group.rows.length > 1 && (
          <KeepsRoom gone={ids.length < 2 && !isAdding && !failure}>
            <AddButton
              {...adds}
              kind={kind}
              by={by}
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
  const failure = !isAdded && adds.failed?.by === row.id ? adds.failed.text : undefined;
  return (
    <li className='flex items-center gap-3 py-1.5'>
      <span className='min-w-0 flex-1'>
        <span className='flex flex-wrap items-baseline justify-between gap-x-4'>
          <span className='min-w-0 text-copy wrap-anywhere text-ink'>
            {isSameAsGroup ? date : title}
          </span>
          <span className='text-copy whitespace-nowrap text-ink tabular-nums'>
            {formatCurrency(Number(row.row.amount), row.row.currency)}
          </span>
        </span>
        {(!isSameAsGroup || failure) && (
          <span className='block text-detail text-ink-quiet'>
            <GivesWay failure={{text: failure}}>{!isSameAsGroup && date}</GivesWay>
          </span>
        )}
      </span>
      <KeepsRoom gone={isAdded} instead={copy.added}>
        <AddButton
          {...adds}
          kind={kind}
          by={row.id}
          ids={[row.id]}
          words={copy.add}
          label={`${copy.add} ${title} on ${date}`}
        />
      </KeepsRoom>
    </li>
  );
}
