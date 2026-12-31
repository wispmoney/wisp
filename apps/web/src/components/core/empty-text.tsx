import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {TEXT_LOOK, TEXT_ROOM} from './text-look';

export type EmptyWords = {title: string; detail?: ReactNode; step?: ReactNode};

type Size = 'page' | 'section';

const LOOK: Record<Size, {place?: string; title: string; detail: string}> = {
  page: {
    place: 'pt-2',
    title: 'pt-heading-top font-display text-heading',
    detail: 'mt-1.5 text-copy',
  },
  section: {place: 'pb-3', title: 'pt-2 text-copy', detail: 'mt-1 text-detail'},
};

const WIDER_FACE_FROM_THE_START = 'font-text';

type LinesProps = {
  title: ReactNode;
  detail?: ReactNode;
  step?: ReactNode;
  size: Size;
  titleFace?: string;
};

const Lines = ({title, detail, step, size, titleFace}: LinesProps) => (
  <>
    <p className={cn('text-balance wrap-anywhere text-ink', LOOK[size].title, titleFace)}>
      {title}
    </p>
    {detail && (
      <p className={cn('text-pretty wrap-anywhere text-ink-quiet', LOOK[size].detail)}>{detail}</p>
    )}
    {step}
  </>
);

const placeOf = (size: Size) => cn('flex flex-col items-start font-text', LOOK[size].place);

type EmptyTextProps = Omit<EmptyWords, 'title'> & {title: ReactNode; size?: Size};

export const EmptyText = ({size = 'section', ...words}: EmptyTextProps) => (
  <div className={placeOf(size)}>
    <Lines size={size} {...words} />
  </div>
);

const Unsaid = ({words}: {words: string}) => (
  <span data-words={words} className='after:content-[attr(data-words)]' />
);

export type LongestEmpty = Record<'title' | 'detail' | 'step', string>;

export const EmptyTextRoom = ({title, detail, step}: LongestEmpty) => (
  <div className={placeOf('page')}>
    <Lines
      size='page'
      titleFace={WIDER_FACE_FROM_THE_START}
      title={<Unsaid words={title} />}
      detail={<Unsaid words={detail} />}
      step={
        <span className={cn('inline-flex items-center', TEXT_LOOK, TEXT_ROOM)}>
          <Unsaid words={step} />
        </span>
      }
    />
  </div>
);
