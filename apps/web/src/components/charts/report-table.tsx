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
  'data-testid'?: string;
};

const ROW =
  'figure relative grid grid-cols-[repeat(auto-fit,minmax(min(100%,var(--figure-need)),1fr))] items-baseline gap-x-1.5 border-b border-rule py-(--day-space) [--day-space:--spacing(2)]';
const PRESSED_ROW =
  'pointer-coarse:gap-y-press-gap pointer-coarse:[--day-space:calc(var(--spacing-press-gap)/2)]';
const NAME = 'absolute top-(--day-space) left-0 text-left font-normal';
const TWO_LINES = 'min-h-[calc(2lh+2*var(--day-space)+1px)]';
const NAME_ROOM = {
  day: {row: 'pl-14.5', name: undefined},
  period: {row: 'pl-33', name: 'w-31'},
} as const;
const HEAD = 'text-right font-normal';
const FIRST_HEAD = cn(HEAD, 'w-max max-w-[calc(100%+(--spacing(7)))] justify-self-end');
const LINK = 'hit-area hit-side-tight rounded-focus text-action focus-inside hover:underline';

export function ReportTable({
  caption,
  names,
  columns,
  rows,
  longest,
  'data-testid': testId,
}: ReportTableProps) {
  const {row: nameRoom, name: nameWidth} = NAME_ROOM[names.room];
  const row = {role: 'row', style: measured(longest)};
  const name = cn(NAME, nameWidth);
  return (
    <table
      role='table'
      className='flex w-full flex-col font-text text-detail text-ink'
      data-testid={testId}
    >
      <caption className='sr-only'>{caption}</caption>
      <thead role='rowgroup' className='text-ink-quiet'>
        <tr {...row} className={cn(ROW, nameRoom)}>
          <th role='columnheader' scope='col' className={name}>
            {names.label}
          </th>
          {columns.map((column, index) => (
            <th
              key={column}
              role='columnheader'
              scope='col'
              className={index === 0 ? FIRST_HEAD : HEAD}
            >
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role='rowgroup'>
        {rows.map(({key, name: shown, spokenName, detail, cells}) => (
          <tr key={key} {...row} className={cn(ROW, PRESSED_ROW, nameRoom, detail && TWO_LINES)}>
            <th role='rowheader' scope='row' className={name}>
              {spokenName ? (
                <>
                  <span aria-hidden>{shown}</span>
                  <span className='sr-only'>{spokenName}</span>
                </>
              ) : (
                shown
              )}
              {detail && <span className='block text-ink-quiet'>{detail}</span>}
            </th>
            {cells === 'no-data' ? (
              <td
                role='cell'
                colSpan={columns.length}
                className='col-span-full text-right text-ink-quiet'
              >
                No data
              </td>
            ) : (
              cells.map((cell, index) => (
                <td key={columns[index]} role='cell' className='@container text-right font-normal'>
                  <Cell cell={cell} longest={longest} />
                </td>
              ))
            )}
          </tr>
        ))}
      </tbody>
    </table>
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
