import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';

import {LinkWords} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {TEXT_LOOK, TEXT_ROOM} from '@/components/core/text-look';
import {cn} from '@/utils/cn';
import {dayLabel} from '@/utils/day-labels';

import {LONGEST_DAY, onlyDay} from '../utils/line-room';
import type {ReadingDay} from '../utils/reading-days';

export type LongestLink = {day: ReadingDay; only?: (day: ReadingDay) => string};

export type LineRoom = {longest?: LongestLink[]; tableTitles?: string[]};

const LINK_ROOM = cn('inline-flex items-center', TEXT_LOOK, TEXT_ROOM);
const NO_TITLES: string[] = [];

export function DayLine({
  longest = LONGEST_DAY,
  tableTitles = NO_TITLES,
  nothing,
  currency,
  link,
  table,
}: LineRoom & {
  nothing?: (day: string) => string;
  currency: string;
  link: ReactNode;
  table: ReactNode;
}) {
  return (
    <div className='flex justify-between gap-x-4 gap-y-1 font-text @max-day-line:flex-col @max-day-line:items-start'>
      <div className='@container flex min-h-day-line w-full min-w-0 flex-1 items-center [--figure-beside:--spacing(5)]'>
        <div className='min-w-0 grow'>
          <HoldRoom
            room={[
              ...longest.map(({day, only}, i) => (
                <span key={i} className={LINK_ROOM}>
                  <LinkWords trailingIcon={<ChevronRight aria-hidden />}>
                    {onlyDay({day, only}, currency)}
                  </LinkWords>
                </span>
              )),
              <NothingOn key='nothing' day={LONGEST_DAY[0].day} nothing={nothing} />,
            ]}
          >
            <div className='flex h-full items-center'>{link}</div>
          </HoldRoom>
        </div>
      </div>
      <div className='min-h-link shrink-0'>
        <HoldRoom
          room={tableTitles.map((title) => (
            <span key={title} className={LINK_ROOM}>
              {title}
            </span>
          ))}
        >
          <div className='flex min-h-link items-center justify-end @max-day-line:justify-start'>
            {table}
          </div>
        </HoldRoom>
      </div>
    </div>
  );
}

export function NothingOn({
  day,
  nothing,
}: {
  day: ReadingDay;
  nothing: ((day: string) => string) | undefined;
}) {
  return nothing && <p className='text-link text-ink-quiet'>{nothing(dayLabel(day.date))}</p>;
}
