import {Link} from '@tanstack/react-router';
import {ChevronRight} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
import {ScrollArea, ScrollBar} from '@/components/ui/scroll-area';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {TagPill} from '@/features/banking/components/tag-pill';
import {Bone, LoadingLabel, TextBone} from '@/features/dashboard/components/loading';
import {
  BOLD_FIGURE_CHAR,
  FIGURE_CHAR,
  figureColumnWidth,
  signedPct,
  wholeCents,
} from '@/features/dashboard/utils/format';
import type {MonthPoint} from '@/features/dashboard/utils/overview';
import {cn} from '@/utils/cn';

import {useTagMonthlyTotals} from '../api/use-tag-monthly-totals';
import {
  type TagCell,
  type TagColumn,
  type TagFlow,
  type TagRow,
  tagColumns,
  tagRows,
} from '../utils/tag-figures';

/** The strongest cell's share of the heat colour behind its amount. */
const HEAT_MAX = 0.18;
const SKELETON_ROWS = 3;
/** The figure columns' width while the amounts load. */
const SKELETON_COLUMN = '6rem';
const NAME_COLUMN = 'w-36 sm:w-48';
const PHONE_LINE = 'grid items-center gap-x-2';

/**
 * Each tag's spending or income in the period picked on Insights, by month or, for a long period, by year. Hidden
 * while the owner has no tags, or none has money in the whole history.
 */
export function TagTotalsCard({
  today,
  from,
  to,
  byYear,
  months,
}: {
  today: string;
  /** The period's first and last month, `YYYY-MM`. */
  from: string;
  to: string;
  byYear: boolean;
  /** The period's months as the history reports them; null while it loads. */
  months: MonthPoint[] | null;
}) {
  const [flow, setFlow] = useState<TagFlow>('spending');
  const tags = useGetTags();
  const totals = useTagMonthlyTotals(today, !!tags.tags?.length);
  const columns = tagColumns({
    from,
    to,
    byYear,
    today,
    incomplete: new Set((months ?? []).filter((point) => !point.complete).map(({month}) => month)),
  });
  const control = <FlowControl flow={flow} onChange={setFlow} />;

  if (tags.tags?.length === 0) return null;
  if (totals.isError || (tags.isError && !tags.tags))
    return (
      <TagCard>
        <LoadErrorState
          size='section'
          className='px-4 pb-2'
          title="Couldn't load your tag totals"
          error={totals.isError ? totals.error : tags.error}
          onRetry={() => void (totals.isError ? totals.refetch() : tags.refetch())}
        />
      </TagCard>
    );
  if (!totals.totals || !tags.tags || !months)
    return (
      <TagCard control={control} busy>
        <TagTable columns={columns} columnWidth={SKELETON_COLUMN} rows={null} />
        <PhoneRows columns={columns} columnWidth={SKELETON_COLUMN} rows={null} />
      </TagCard>
    );
  const currency = totals.totals.baseCurrency;
  const known = new Set(tags.tags.map((tag) => tag.id));
  const hasMoney = totals.totals.months.some((month) =>
    month.tags.some((part) => known.has(part.tagId)),
  );
  if (!hasMoney) return null;

  const rows = tagRows(totals.totals, tags.tags, columns, flow);
  const figures = [
    ...columns.map((column) => column.label),
    ...rows.flatMap((row) => [...row.cells, row.total].map((cell) => money(cell, currency))),
  ];
  // The table's Total is bold and carries its own end padding; the phone rows show no Total line.
  const columnWidth = figureColumnWidth(figures, {perChar: BOLD_FIGURE_CHAR, padding: 2, min: 4.5});
  const phoneColumnWidth = figureColumnWidth(figures, {
    perChar: FIGURE_CHAR,
    padding: 1.5,
    min: 4.5,
  });
  const shown = {rows, currency, verb: flow === 'spending' ? 'spent' : 'received'};

  return (
    <TagCard control={control}>
      {rows.length === 0 ? (
        <p className='px-4 pb-4 text-body-small text-muted-foreground'>
          {flow === 'spending'
            ? 'No tagged spending in this period.'
            : 'No tagged income in this period.'}
        </p>
      ) : (
        <>
          <TagTable columns={columns} columnWidth={columnWidth} rows={shown} />
          <PhoneRows columns={columns} columnWidth={phoneColumnWidth} rows={shown} />
        </>
      )}
    </TagCard>
  );
}

type ShownRows = {rows: TagRow[]; currency: string | null; verb: string};

const money = (cell: TagCell, currency: string | null) => wholeCents(cell.cents, currency);

function FlowControl({flow, onChange}: {flow: TagFlow; onChange: (flow: TagFlow) => void}) {
  return (
    <div className='flex gap-1'>
      {(['spending', 'income'] as const).map((value) => (
        <Button
          key={value}
          size='sm'
          variant={flow === value ? 'secondary' : 'outline'}
          aria-pressed={flow === value}
          onClick={() => onChange(value)}
        >
          {value === 'spending' ? 'Spent' : 'Received'}
        </Button>
      ))}
    </div>
  );
}

function TagCard({
  control,
  busy = false,
  children,
}: {
  control?: ReactNode;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <Card
      role='region'
      aria-label='Tags'
      aria-busy={busy || undefined}
      className='min-w-0 overflow-hidden'
    >
      {busy && <LoadingLabel>Loading tags</LoadingLabel>}
      <header className='flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 pt-4 pb-3'>
        <div className='min-w-0'>
          <h2 className='text-card-title'>Tags</h2>
          <p className='mt-0.5 text-body-small text-muted-foreground'>
            A transaction with two tags counts toward both.
          </p>
        </div>
        {control}
      </header>
      {children}
    </Card>
  );
}

function ColumnLabel({column}: {column: TagColumn}) {
  return (
    <span className='numeric'>
      {column.label}
      {column.soFar && (
        <span className='block text-body-small font-normal text-muted-foreground'>so far</span>
      )}
    </span>
  );
}

/** The table from `sm`; null rows draw the loading rows under the same headings. */
function TagTable({
  columns,
  columnWidth,
  rows,
}: {
  columns: TagColumn[];
  columnWidth: string;
  rows: ShownRows | null;
}) {
  const highest = Math.max(
    1,
    ...(rows?.rows ?? []).flatMap((row) => row.cells.map((cell) => cell.cents)),
  );
  return (
    <ScrollArea type='auto' className='pb-2 max-sm:hidden'>
      <table
        className='w-full table-fixed text-body'
        style={{minWidth: `calc(12rem + ${columns.length + 1} * ${columnWidth})`}}
      >
        <colgroup>
          <col className={NAME_COLUMN} />
          {columns.map((column) => (
            <col key={column.key} style={{width: columnWidth}} />
          ))}
          <col style={{width: columnWidth}} />
        </colgroup>
        <thead>
          <tr className='text-label text-muted-foreground'>
            <th className='sticky left-0 z-[1] bg-card pr-3 pb-2 pl-4 text-left align-top font-medium'>
              Tag
            </th>
            {columns.map((column) => (
              <th key={column.key} className='px-2 pb-2 text-right align-top font-medium'>
                <ColumnLabel column={column} />
              </th>
            ))}
            <th className='pr-4 pb-2 pl-2 text-right align-top font-medium'>Total</th>
          </tr>
        </thead>
        <tbody className='divide-y divide-border/60 border-t'>
          {rows
            ? rows.rows.map((row) => (
                <tr key={row.tag.id}>
                  <th
                    scope='row'
                    className='sticky left-0 z-[1] bg-card pr-3 pl-4 text-left font-normal'
                  >
                    <TagPill tag={row.tag} className='max-w-full' />
                  </th>
                  {row.cells.map((cell, index) => (
                    <td key={cell.key} className='p-0.5'>
                      <Amount
                        cell={cell}
                        currency={rows.currency}
                        label={cellLabel(row, columns[index], cell, rows)}
                        heat={cell.cents > 0 ? (cell.cents / highest) * HEAT_MAX : 0}
                        className='min-h-10 justify-end pointer-coarse:min-h-11'
                      />
                    </td>
                  ))}
                  <td className='p-0.5 pr-2.5'>
                    <Amount
                      cell={row.total}
                      currency={rows.currency}
                      label={totalLabel(row, rows)}
                      className='min-h-10 justify-end font-medium pointer-coarse:min-h-11'
                    />
                  </td>
                </tr>
              ))
            : Array.from({length: SKELETON_ROWS}, (_, index) => (
                <tr key={index} aria-hidden='true'>
                  <th className='sticky left-0 z-[1] bg-card pr-3 pl-4 text-left font-normal'>
                    <span className='flex min-h-10 items-center gap-1.5'>
                      <Bone className='size-1.5 rounded-full' />
                      <TextBone className='w-[8em]' />
                    </span>
                  </th>
                  {[...columns, null].map((column) => (
                    <td key={column?.key ?? 'total'} className='px-2.5 text-right'>
                      <TextBone className='w-[4em]' />
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
      <ScrollBar orientation='horizontal' />
    </ScrollArea>
  );
}

const cellLabel = (row: TagRow, column: TagColumn, cell: TagCell, rows: ShownRows) =>
  `${row.tag.name}, ${column.name}${column.soFar ? ' so far' : ''}: ${money(cell, rows.currency)} ${rows.verb}`;
const totalLabel = (row: TagRow, rows: ShownRows) =>
  `${row.tag.name}, total: ${money(row.total, rows.currency)} ${rows.verb}`;

/** Change from the column before the latest to the latest. */
function change(row: TagRow) {
  const latest = row.cells[row.cells.length - 1].cents;
  const before = row.cells[row.cells.length - 2]?.cents ?? 0;
  if (before > 0) return signedPct((latest - before) / before);
  return latest > 0 ? 'new' : '–';
}

/**
 * Below `sm`: one row per tag with the latest month or year and its change; the row opens every period and the
 * total. Null rows draw the loading rows under the same headings.
 */
function PhoneRows({
  columns,
  columnWidth,
  rows,
}: {
  columns: TagColumn[];
  columnWidth: string;
  rows: ShownRows | null;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const latest = columns[columns.length - 1];
  const previous = columns[columns.length - 2];
  // The change sits under the amount: three figure columns overflow 320px at large text.
  const grid = {gridTemplateColumns: `minmax(0,1fr) calc(${columnWidth} - 1.25rem)`};
  const newestFirst = [...columns].reverse();
  return (
    <div className='pb-2 sm:hidden'>
      <p
        aria-hidden='true'
        style={grid}
        className={cn(
          PHONE_LINE,
          'border-b pr-4 pb-2 pl-8 text-label font-medium text-muted-foreground',
        )}
      >
        <span>Tag</span>
        <span className='text-right'>
          <ColumnLabel column={latest} />
          {previous && (
            <span className='block text-body-small font-normal'>vs {previous.label}</span>
          )}
        </span>
      </p>
      <ul>
        {rows
          ? rows.rows.map((row) => {
              const expanded = open === row.tag.id;
              const latestCell = row.cells[row.cells.length - 1];
              return (
                <li key={row.tag.id} className='border-b border-border/60 last:border-b-0'>
                  <button
                    type='button'
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : row.tag.id)}
                    style={grid}
                    className={cn(
                      PHONE_LINE,
                      'relative min-h-11 w-full py-1.5 pr-4 pl-8 text-left text-body hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                      expanded && 'selected-edge wash-selection hover:wash-selection-hover',
                    )}
                  >
                    <ChevronRight
                      aria-hidden='true'
                      className={cn(
                        'absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground transition-transform',
                        expanded && 'rotate-90',
                      )}
                    />
                    <span className='flex min-w-0'>
                      <TagPill tag={row.tag} className='max-w-full' />
                    </span>
                    <span className='text-right numeric whitespace-nowrap'>
                      <span className={cn(latestCell.cents === 0 && 'text-faint')}>
                        {latestCell.cents === 0 ? '–' : money(latestCell, rows.currency)}
                      </span>
                      {previous && (
                        <span className='block text-body-small text-muted-foreground'>
                          {change(row)}
                        </span>
                      )}
                    </span>
                  </button>
                  {expanded && (
                    <ul
                      aria-label={`${row.tag.name} by ${/^\d{4}$/.test(latest.key) ? 'year' : 'month'}`}
                      className='grid gap-1 bg-muted/20 px-4 py-2'
                      style={{
                        gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, calc(${columnWidth} + 3rem)), 1fr))`,
                      }}
                    >
                      {newestFirst.map((column) => {
                        const cell = row.cells[columns.indexOf(column)];
                        return (
                          <li key={column.key}>
                            <Amount
                              cell={cell}
                              currency={rows.currency}
                              label={cellLabel(row, column, cell, rows)}
                              lead={<ColumnLabel column={column} />}
                              className='min-h-11 justify-between gap-2'
                            />
                          </li>
                        );
                      })}
                      <li>
                        <Amount
                          cell={row.total}
                          currency={rows.currency}
                          label={totalLabel(row, rows)}
                          lead='Total'
                          className='min-h-11 justify-between gap-2 font-medium'
                        />
                      </li>
                    </ul>
                  )}
                </li>
              );
            })
          : Array.from({length: SKELETON_ROWS}, (_, index) => (
              <li
                key={index}
                aria-hidden='true'
                style={grid}
                className={cn(PHONE_LINE, 'min-h-11 border-b border-border/60 py-1.5 pr-4 pl-8')}
              >
                <span className='flex items-center gap-1.5 text-body'>
                  <Bone className='size-1.5 rounded-full' />
                  <TextBone className='w-[7em]' />
                </span>
                <span className='text-right text-body'>
                  <TextBone className='w-[4em]' />
                </span>
              </li>
            ))}
      </ul>
    </div>
  );
}

function Amount({
  cell,
  currency,
  label,
  lead,
  heat = 0,
  className,
}: {
  cell: TagCell;
  currency: string | null;
  label: string;
  lead?: ReactNode;
  heat?: number;
  className?: string;
}) {
  const classes = cn(
    'flex items-center rounded-sm px-2 text-body numeric whitespace-nowrap',
    className,
  );
  const leading = lead && (
    <span className='text-left font-normal text-muted-foreground'>{lead}</span>
  );
  if (cell.cents === 0)
    return (
      <span aria-hidden={!lead || undefined} className={cn(classes, 'text-faint')}>
        {leading}–
      </span>
    );
  return (
    <Link
      to='/transactions'
      search={cell.search}
      aria-label={label}
      className={cn(
        classes,
        'hover:outline-1 hover:outline-foreground focus-visible:outline-2 focus-visible:outline-ring',
      )}
      style={{
        background: heat
          ? `color-mix(in srgb, var(--color-chart-heat) ${heat * 100}%, transparent)`
          : undefined,
      }}
    >
      {leading}
      {money(cell, currency)}
    </Link>
  );
}
