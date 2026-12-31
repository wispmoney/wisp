import {Link} from '@tanstack/react-router';
import {type CSSProperties, useRef, useState} from 'react';

import {Figure} from '@/components/core/figure';
import {useMeasured} from '@/components/core/use-measured';
import {cn} from '@/utils/cn';
import {type FigureText, measured} from '@/utils/figure-text';

import type {ChartLink} from './chart-link';

type ReportCell = {text: string; link?: ChartLink} | null;

export type ReportRow = {
  key: string;
  name: string;
  spokenName?: string;
  detail?: string;
  noData?: string;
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
const DAY_ROOM = 'pl-14.5';
const NAME_ABOVE = {
  name: 'static col-span-full w-auto',
  pressedRow: 'pointer-coarse:gap-y-0 pointer-coarse:pb-0 pointer-coarse:[&>td]:my-(--day-space)',
  pressedName: 'pointer-coarse:-mb-(--day-space)',
} as const;
const HEAD_TEXT = 'text-meta font-normal wide:text-detail';
const HEAD_LETTER = 0.48;
const LINK = 'hit-area hit-side-tight rounded-focus text-action focus-inside hover:underline';

export const DetailedName = ({name, detail}: Pick<ReportRow, 'name' | 'detail'>) => (
  <>
    {name}
    {detail && <span className='text-ink-quiet'>, {detail}</span>}
  </>
);

const wordsOf = ({name, detail}: Pick<ReportRow, 'name' | 'detail'>) =>
  detail ? `${name}, ${detail}` : name;

function useNameRoom(namesTried: string[][], isFixed: boolean) {
  const table = useRef<HTMLDivElement>(null);
  const [tried, setTried] = useState(-1);
  const [room, setRoom] = useState<number>();
  useMeasured(
    table,
    isFixed ? null : namesTried.map((names) => names.join('|')).join('||'),
    (element) => [...element.querySelectorAll<HTMLElement>('[data-full-size]')],
    (element, sizes) => {
      const fitting = sizes.findIndex(({offsetWidth}) => offsetWidth < element.clientWidth);
      const names = sizes[fitting]?.firstElementChild as HTMLElement | undefined;
      setTried(fitting);
      setRoom(names && names.offsetWidth + 1);
    },
  );
  const isBeside = (words: string) => isFixed || Boolean(namesTried[tried]?.includes(words));
  return {table, room, isBeside};
}

function FullSize({
  names,
  columns,
  style,
}: {
  names: string[];
  columns: string[];
  style: CSSProperties;
}) {
  return (
    <div aria-hidden className='invisible absolute inset-x-0 top-0 h-0 overflow-hidden'>
      <div
        data-full-size=''
        style={style}
        className='flex w-max gap-x-1.5 whitespace-nowrap figure'
      >
        <span className='grid pr-0.5 *:[grid-area:1/1]'>
          {names.map((words) => (
            <span key={words} data-words={words} className='after:content-[attr(data-words)]' />
          ))}
        </span>
        {columns.map((column) => (
          <span key={column} className='w-[max(var(--figure-ems)*1em,var(--head-need))]' />
        ))}
      </div>
    </div>
  );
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
  const isDays = names.room === 'day';
  const namesOf = (counted: ReportRow[]) => [...new Set([names.label, ...counted.map(wordsOf)])];
  const namesTried = [namesOf(rows), namesOf(rows.filter(({detail}) => !detail))];
  const {table, room, isBeside} = useNameRoom(namesTried, isDays);
  const headLetters = Math.max(...columns.map((column) => column.length));
  const needs = {...measured(longest), '--head-need': `${headLetters * HEAD_LETTER}em`};
  const row = {
    role: 'row',
    style: {
      ...needs,
      paddingLeft: room,
      '--column-share': `calc((100% - ${columns.length - 1} * var(--column-gap)) / ${columns.length} - 0.5px)`,
    },
  };
  const nameLook = (words: string) => {
    const above = isBeside(words) ? undefined : NAME_ABOVE;
    return {
      above,
      name: {
        className: cn(NAME, above?.name),
        style: above ? {marginLeft: room && -room} : {width: room},
      },
    };
  };
  const {name: labelLook} = nameLook(names.label);
  return (
    <div ref={table} className='@container relative font-text text-row wide:text-detail'>
      {!isDays &&
        namesTried.map((tried, index) => (
          <FullSize key={index} names={tried} columns={columns} style={needs} />
        ))}
      <table role='table' className='flex w-full flex-col text-ink' data-testid={testId}>
        <caption className='sr-only'>{caption}</caption>
        <thead role='rowgroup' className='text-ink-quiet'>
          <tr {...row} className={cn(ROW, isDays && DAY_ROOM)}>
            <th
              role='columnheader'
              scope='col'
              className={cn(labelLook.className, HEAD_TEXT)}
              style={labelLook.style}
            >
              {names.label}
            </th>
            {columns.map((column) => (
              <th
                key={column}
                role='columnheader'
                scope='col'
                className={cn('text-right', HEAD_TEXT)}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role='rowgroup'>
          {rows.map(({key, name: shown, spokenName, detail, noData: ownNoData, cells}) => {
            const {above, name} = nameLook(wordsOf({name: shown, detail}));
            return (
              <tr
                key={key}
                {...row}
                className={cn(ROW, PRESSED_ROW, isDays && DAY_ROOM, above?.pressedRow)}
              >
                <th
                  role='rowheader'
                  scope='row'
                  className={cn(name.className, above?.pressedName)}
                  style={name.style}
                >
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
                    {ownNoData ?? noData}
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
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Cell({cell, longest}: {cell: ReportCell; longest: FigureText}) {
  if (!cell) return null;
  const figure = (
    <Figure size='table-cell' longest={longest}>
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
