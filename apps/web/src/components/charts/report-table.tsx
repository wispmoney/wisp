import {Link} from '@tanstack/react-router';

import {Figure} from '@/components/core/figure';
import {cn} from '@/utils/cn';
import {type FigureText, measured} from '@/utils/figure-text';

import type {ChartLink} from './chart-link';

export type ReportCell = {text: string; link?: ChartLink} | null;

export type ReportRow = {
  key: string;
  name: string;
  spokenName?: string;
  detail?: string;
  cells: ReportCell[] | 'no-data';
};

type ReportTableProps = {
  caption: string;
  names: {label: string; room: 'day' | 'period'};
  columns: string[];
  rows: ReportRow[];
  longest: FigureText;
  noData?: string;
  'data-testid'?: string;
};

const ROW =
  'figure relative grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(var(--figure-need),var(--head-need),var(--column-share))),1fr))] items-baseline gap-x-(--column-gap) [--column-gap:--spacing(1.5)] border-b border-rule py-(--day-space) [--day-space:--spacing(2)] [&>:last-child]:-col-end-1';
const PRESSED_ROW =
  'pointer-coarse:gap-y-press-gap pointer-coarse:[--day-space:calc(var(--spacing-press-gap)/2)]';
const NAME = 'absolute top-(--day-space) left-0 text-left font-normal';
const DAY_ROOM = {row: 'pl-14.5', name: undefined};
const PERIOD_ROOMS = [
  {letters: 17, row: 'pl-33', name: 'w-31'},
  {letters: 23, row: 'pl-38', name: 'w-36'},
] as const;
const NAME_ABOVE = {
  always: {
    row: 'pl-0',
    name: 'static col-span-full w-auto',
    pressedRow: 'pointer-coarse:gap-y-0 pointer-coarse:pb-0 pointer-coarse:[&>td]:my-(--day-space)',
    pressedName: 'pointer-coarse:-mb-(--day-space)',
  },
  two: {
    row: '@max-phone:pl-0',
    name: '@max-phone:static @max-phone:col-span-full @max-phone:w-auto',
    pressedRow:
      'pointer-coarse:@max-phone:gap-y-0 pointer-coarse:@max-phone:pb-0 pointer-coarse:@max-phone:[&>td]:my-(--day-space)',
    pressedName: 'pointer-coarse:@max-phone:-mb-(--day-space)',
  },
  three: {
    row: '@max-sm:pl-0',
    name: '@max-sm:static @max-sm:col-span-full @max-sm:w-auto',
    pressedRow:
      'pointer-coarse:@max-sm:gap-y-0 pointer-coarse:@max-sm:pb-0 pointer-coarse:@max-sm:[&>td]:my-(--day-space)',
    pressedName: 'pointer-coarse:@max-sm:-mb-(--day-space)',
  },
} as const;
const HEAD = 'text-right font-normal';
const HEAD_LETTER = 0.48;
const LINK = 'hit-area hit-side-tight rounded-focus text-action focus-inside hover:underline';

export const DetailedName = ({name, detail}: Pick<ReportRow, 'name' | 'detail'>) => (
  <>
    {name}
    {detail && <span className='text-ink-quiet'>, {detail}</span>}
  </>
);

function nameLayout(room: 'day' | 'period', columns: number, rows: ReportRow[]) {
  if (room === 'day') return {beside: DAY_ROOM, above: undefined};
  const longest = Math.max(
    0,
    ...rows.map(({name, detail}) => (detail ? `${name}, ${detail}` : name).length),
  );
  const beside = PERIOD_ROOMS.find(({letters}) => longest <= letters);
  if (!beside) return {beside: undefined, above: NAME_ABOVE.always};
  return {beside, above: NAME_ABOVE[columns > 2 ? 'three' : 'two']};
}

export function ReportTable({
  caption,
  names,
  columns,
  rows,
  longest,
  noData = 'No data',
  'data-testid': testId,
}: ReportTableProps) {
  const {beside, above} = nameLayout(names.room, columns.length, rows);
  const headLetters = Math.max(...columns.map((column) => column.length));
  const row = {
    role: 'row',
    style: {
      ...measured(longest),
      '--head-need': `${headLetters * HEAD_LETTER}em`,
      '--column-share': `calc((100% - ${columns.length - 1} * var(--column-gap)) / ${columns.length} - 0.5px)`,
    },
  };
  const name = cn(NAME, beside?.name, above?.name);
  return (
    <div className='@container'>
      <table
        role='table'
        className='flex w-full flex-col font-text text-detail text-ink'
        data-testid={testId}
      >
        <caption className='sr-only'>{caption}</caption>
        <thead role='rowgroup' className='text-ink-quiet'>
          <tr {...row} className={cn(ROW, beside?.row, above?.row)}>
            <th role='columnheader' scope='col' className={name}>
              {names.label}
            </th>
            {columns.map((column) => (
              <th key={column} role='columnheader' scope='col' className={HEAD}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role='rowgroup'>
          {rows.map(({key, name: shown, spokenName, detail, cells}) => (
            <tr
              key={key}
              {...row}
              className={cn(ROW, PRESSED_ROW, beside?.row, above?.row, above?.pressedRow)}
            >
              <th role='rowheader' scope='row' className={cn(name, above?.pressedName)}>
                {spokenName ? (
                  <>
                    <span aria-hidden>{shown}</span>
                    <span className='sr-only'>{spokenName}</span>
                  </>
                ) : (
                  <DetailedName name={shown} detail={detail} />
                )}
              </th>
              {cells === 'no-data' ? (
                <td
                  role='cell'
                  colSpan={columns.length}
                  className='col-span-full text-right text-ink-quiet'
                >
                  {noData}
                </td>
              ) : (
                cells.map((cell, index) => (
                  <td
                    key={columns[index]}
                    role='cell'
                    className='@container text-right font-normal'
                  >
                    <Cell cell={cell} longest={longest} />
                  </td>
                ))
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Cell({cell, longest}: {cell: ReportCell; longest: FigureText}) {
  if (!cell) return null;
  const figure = (
    <Figure size='detail' longest={longest}>
      {cell.text}
    </Figure>
  );
  return cell.link ? (
    <Link {...cell.link} className={LINK}>
      {figure}
    </Link>
  ) : (
    figure
  );
}
