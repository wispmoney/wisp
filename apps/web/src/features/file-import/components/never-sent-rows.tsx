import type {
  BankImportNeverSentKind,
  BankImportNeverSentRow,
  BankImportSummary,
} from '@wisp/contracts';
import {ChevronRight, FileX} from 'lucide-react';
import {useId, useState} from 'react';
import {toast} from 'sonner';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {PendingLabel} from '@/components/shared/pending-label';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {HttpError, wasToasted} from '@/utils/api';

import {
  useAddNeverSentRows,
  useBankImportNeverSentRows,
  useRefreshNeverSentRows,
} from '../api/use-bank-import-never-sent-rows';
import {formatCount, plural} from '../utils/import-format';
import {IMPORT_TILE} from '../utils/import-tile';
import {
  NEVER_SENT_COPY,
  type NeverSentGroup,
  neverSentCount,
  neverSentGroups,
  neverSentRowTitle,
} from '../utils/never-sent-rows';

const GROUPS_PAGE = 50;
const GROUP_ROWS = 5;

/**
 * The import's rows on days bank sync is final for that the bank never sent, of one kind: left out by the import, or
 * removed by a later sync. One folded line, which opens a list grouped by counterparty (else description), so a kind
 * of payment the bank leaves out shows as one group. Each row and each group can be added (back); nothing adds every
 * row at once. Added rows stay listed as added.
 */
export function NeverSentRows({
  summary,
  kind,
  added,
  onAdded,
}: {
  summary: BankImportSummary;
  kind: BankImportNeverSentKind;
  added: ReadonlySet<string>;
  onAdded: (ids: readonly string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const count = neverSentCount(summary, kind);
  // Opened once in this summary, the list stays so its added rows can show as added.
  if (count === 0 && !open) return null;
  return (
    <section
      className='grid grid-cols-1 overflow-hidden rounded-lg border'
      data-testid={
        kind === 'not_in_bank' ? 'bank-import-never-sent' : 'bank-import-removed-by-sync'
      }
    >
      <button
        type='button'
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className='flex min-h-11 w-full items-center gap-2 px-4 py-2.5 text-left text-body hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
      >
        <ChevronRight
          aria-hidden='true'
          className={`size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
        />
        {NEVER_SENT_COPY[kind].line(count)}
      </button>
      {open && (
        <div id={listId} className='border-t'>
          <NeverSentList summary={summary} kind={kind} added={added} onAdded={onAdded} />
        </div>
      )}
    </section>
  );
}

function NeverSentList({
  summary,
  kind,
  added,
  onAdded,
}: {
  summary: BankImportSummary;
  kind: BankImportNeverSentKind;
  added: ReadonlySet<string>;
  onAdded: (ids: readonly string[]) => void;
}) {
  const copy = NEVER_SENT_COPY[kind];
  const {
    data: allRows,
    error,
    isPending,
    isError,
    refetch,
  } = useBankImportNeverSentRows(summary.id, true);
  const {addNeverSentRows} = useAddNeverSentRows();
  const refreshRows = useRefreshNeverSentRows(summary.id);
  // The rows of the add on its way, so its button shows it and the others wait.
  const [adding, setAdding] = useState<readonly string[] | null>(null);
  const [shown, setShown] = useState(GROUPS_PAGE);

  if (isPending)
    return (
      <ul role='status' aria-label={copy.loading} className='grid grid-cols-1 px-1'>
        <TileRowsSkeleton count={Math.min(neverSentCount(summary, kind), 4) || 1} />
      </ul>
    );
  if (isError)
    return (
      <LoadErrorState
        size='section'
        className='px-4'
        title="Couldn't load these rows"
        error={error}
        onRetry={refetch}
      />
    );

  const add = async (ids: string[]) => {
    setAdding(ids);
    // A group sent in several requests can fail partway: the rows already added show as added.
    const landed = new Set<string>();
    try {
      await addNeverSentRows({
        importId: summary.id,
        rowIds: ids,
        onAdded: (chunk) => {
          for (const id of chunk) landed.add(id);
          onAdded(chunk);
        },
      });
    } catch (failure) {
      const notAdded = ids.length - landed.size;
      if (!wasToasted(failure))
        toast.error(copy.failed(notAdded), {
          description: 'Try again in a moment.',
          id: `bank-import-add-failed-${summary.id}`,
        });
      // Rows of this add may have landed without their answer, or another tab may have added rows: the list is read
      // again, and rows it no longer lists show as added. A 404 means the import is gone, undone elsewhere, and its
      // rows with it, so nothing is read again.
      if (!(failure instanceof HttpError && failure.status === 404))
        void refreshRows().then(onAdded);
    } finally {
      setAdding(null);
    }
  };

  // Both lists of an import share one read; each shows its own kind.
  const groups = neverSentGroups(allRows.filter((row) => row.kind === kind));
  const more = Math.min(GROUPS_PAGE, groups.length - shown);
  return (
    <div className='grid grid-cols-1'>
      <p className='px-4 pt-3 pb-2 text-body-small text-muted-foreground'>{copy.intro}</p>
      <ul className='grid grid-cols-1 divide-y border-t'>
        {groups.slice(0, shown).map((group) => (
          <Group
            key={group.key}
            kind={kind}
            group={group}
            added={added}
            adding={adding}
            onAdd={(ids) => void add(ids)}
          />
        ))}
      </ul>
      {more > 0 && (
        <Button
          variant='ghost'
          className='h-11 w-full rounded-none border-t text-muted-foreground'
          onClick={() => setShown(shown + GROUPS_PAGE)}
        >
          Show {formatCount(more)} more
        </Button>
      )}
    </div>
  );
}

function Group({
  kind,
  group,
  added,
  adding,
  onAdd,
}: {
  kind: BankImportNeverSentKind;
  group: NeverSentGroup;
  added: ReadonlySet<string>;
  adding: readonly string[] | null;
  onAdd: (ids: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  const open = group.rows.filter(({id}) => !added.has(id)).map(({id}) => id);
  // Rows of a group sent in several requests show as added as each lands, so the group stays pending by its rows.
  const addingGroup =
    adding !== null &&
    adding.length > 1 &&
    adding.every((id) => group.rows.some((row) => row.id === id));
  const rows = all ? group.rows : group.rows.slice(0, GROUP_ROWS);
  return (
    <li className='grid grid-cols-1' data-testid='bank-import-never-sent-group'>
      <div className='grid min-h-15 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2'>
        <span aria-hidden='true' className={IMPORT_TILE}>
          <FileX strokeWidth={2} />
        </span>
        <span className='min-w-0'>
          <span className='block text-body wrap-anywhere'>{group.label}</span>
          <span className='block truncate text-body-small text-muted-foreground'>
            {plural(group.rows.length, 'row')}
          </span>
        </span>
        {open.length > 1 || addingGroup ? (
          <Button
            variant='outline'
            size='sm'
            disabled={adding !== null}
            aria-label={
              addingGroup
                ? undefined
                : `${NEVER_SENT_COPY[kind].add} ${formatCount(open.length)} from ${group.label}`
            }
            onClick={() => onAdd(open)}
            className='max-sm:h-11'
          >
            {addingGroup ? (
              <PendingLabel>{NEVER_SENT_COPY[kind].adding}</PendingLabel>
            ) : (
              `${NEVER_SENT_COPY[kind].add} ${formatCount(open.length)}`
            )}
          </Button>
        ) : (
          <span />
        )}
      </div>
      <ul className='grid grid-cols-1 divide-y divide-border/60'>
        {rows.map((row) => (
          <Row
            key={row.id}
            kind={kind}
            row={row}
            groupLabel={group.label}
            added={added.has(row.id)}
            adding={adding?.length === 1 && adding[0] === row.id}
            disabled={adding !== null}
            onAdd={() => onAdd([row.id])}
          />
        ))}
      </ul>
      {!all && group.rows.length > GROUP_ROWS && (
        <TextAction onClick={() => setAll(true)} className='mb-2 ml-14 max-sm:h-11'>
          Show all {formatCount(group.rows.length)}
        </TextAction>
      )}
    </li>
  );
}

function Row({
  kind,
  row,
  groupLabel,
  added,
  adding,
  disabled,
  onAdd,
}: {
  kind: BankImportNeverSentKind;
  row: BankImportNeverSentRow;
  groupLabel: string;
  added: boolean;
  adding: boolean;
  disabled: boolean;
  onAdd: () => void;
}) {
  const copy = NEVER_SENT_COPY[kind];
  const title = neverSentRowTitle(row);
  const date = formatBankTransactionCompactDate(row.row.bookingDate ?? row.row.valueDate);
  // The group's name already says it: the row shows its day alone.
  const sameAsGroup = title.toLocaleLowerCase() === groupLabel.toLocaleLowerCase();
  return (
    // Phones have no room for the amount beside a long name: it goes under the name, and the action spans both lines.
    <li className='grid min-h-11 grid-cols-[minmax(0,1fr)_auto_5.5rem] items-center gap-x-3 py-1.5 pr-2 pl-16 max-sm:grid-cols-[minmax(0,1fr)_auto]'>
      <span className='min-w-0'>
        <span className='block text-body wrap-anywhere'>{sameAsGroup ? date : title}</span>
        {!sameAsGroup && (
          <span className='block truncate text-body-small text-muted-foreground'>{date}</span>
        )}
      </span>
      <span className='text-right text-body max-sm:row-start-2 max-sm:text-left'>
        <CurrencyAmount amount={Number(row.row.amount)} currency={row.row.currency} />
      </span>
      {added ? (
        <span
          role='status'
          className='pr-2 text-right text-body-small text-muted-foreground max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1'
        >
          {copy.added}
        </span>
      ) : (
        <TextAction
          disabled={disabled}
          aria-label={adding ? undefined : `${copy.add} ${title} on ${date}`}
          onClick={onAdd}
          className='justify-self-end max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1 max-sm:h-11'
        >
          {adding ? <PendingLabel>{copy.adding}</PendingLabel> : copy.add}
        </TextAction>
      )}
    </li>
  );
}
