import type {ComponentProps, ReactNode} from 'react';

import {Figure, FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {cn} from '@/utils/cn';
import type {FigureText} from '@/utils/figure-text';

export const STAT =
  'flex h-full min-h-stat flex-col justify-end rounded-focus font-text @stat:flex-row @stat:items-center @stat:justify-start @stat:gap-x-3.5 @stat:[--figure-beside:--spacing(37)]';

export const StatPair = (props: Omit<ComponentProps<typeof FigureRoom>, 'as' | 'className'>) => (
  <FigureRoom
    as='pair'
    className='mt-1.5 border-b border-rule pt-1.75 pb-4.5'
    data-stands
    {...props}
  />
);

type StatPartsProps = {label: ReactNode; longest: FigureText; children: ReactNode};

export const StatParts = ({label, longest, children}: StatPartsProps) => (
  <>
    <span className='inline-flex text-control text-ink-quiet'>{label}</span>
    <Figure size='stat' longest={longest} className='mt-1.5 text-ink @stat:mt-0'>
      {children}
    </Figure>
  </>
);

export const StatLabel = ({icon, children}: {icon: ReactNode; children: string}) => (
  <span className='inline-flex items-center gap-1.5'>
    {icon}
    {children}
  </span>
);

export const LEFT_BY_THEN = 'Left over by then';

type StatRoomProps = {
  icon: ReactNode;
  widest: FigureText;
  isHidden?: boolean;
  children: ReactNode;
};

export const StatRoom = ({icon, widest, isHidden = false, children}: StatRoomProps) => (
  <div className={cn(isHidden && 'invisible')}>
    <HoldRoom
      room={[widest, {text: '0'}].map((figure) => (
        <span key={figure.text} className={STAT}>
          <StatParts label={<StatLabel icon={icon}>{LEFT_BY_THEN}</StatLabel>} longest={figure}>
            {figure.text}
          </StatParts>
        </span>
      ))}
    >
      {children}
    </HoldRoom>
  </div>
);
