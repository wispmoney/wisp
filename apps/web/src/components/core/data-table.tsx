import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {WordBone} from './line-bone';
import {ScrollArea} from './scroll-area';

type DataTableProps = {
  label: string;
  head: readonly [string, ...string[]];
  rows: readonly {key: string; cells: readonly [ReactNode, ...ReactNode[]]}[];
  names?: keyof typeof NAMES;
  isWide?: boolean;
};

const NAMES = {
  long: 'block min-w-36 text-pretty wrap-anywhere',
  short: 'whitespace-nowrap',
} as const;
const TABLE = 'w-full border-collapse font-text text-row text-ink tabular-nums wide:text-meta';
const CELL = 'py-2 pl-4 text-right align-top font-normal';
const NAME = 'py-2 text-left align-top font-normal';
const LINE = 'border-b border-rule';

export function DataTable({label, head, rows, names = 'long', isWide = false}: DataTableProps) {
  const [nameHead, ...cellHeads] = head;
  return (
    <ScrollArea sideways label={label}>
      <div data-ends-in-rows className='w-fit min-w-full pb-scrollbar'>
        <table aria-label={label} className={cn(TABLE, isWide && 'min-w-110')}>
          <thead className='text-meta whitespace-nowrap text-ink-quiet wide:text-detail'>
            <tr className={LINE}>
              <th scope='col' className={NAME}>
                {nameHead}
              </th>
              {cellHeads.map((name) => (
                <th key={name} scope='col' className={CELL}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({key, cells: [name, ...cells]}) => (
              <tr key={key} className={LINE}>
                <th scope='row' className={NAME}>
                  <span className={NAMES[names]}>{name}</span>
                </th>
                {cells.map((cell, index) => (
                  <td key={cellHeads[index]} className={CELL}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ScrollArea>
  );
}

export function TableBones({count}: {count: number}) {
  return (
    <div aria-hidden className='pb-scrollbar font-text text-row wide:text-meta'>
      {Array.from({length: count}, (_, index) => (
        <div key={index} className={cn('flex justify-between gap-4 py-2', LINE)}>
          <WordBone className='w-36' />
          <WordBone className='w-16' />
        </div>
      ))}
    </div>
  );
}
