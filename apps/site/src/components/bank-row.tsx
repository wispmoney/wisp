import {Check} from 'lucide-react';
import type {ReactNode} from 'react';

import {TextLink} from '@/components/core/button';
import {LineBone, WordsBone} from '@/components/core/line-bone';
import {BankMarkFace} from '@/features/banking/components/bank-mark-face';
import {cn} from '@/utils/cn';

const SYNC_ANSWERS = {
  available: 'Available',
  planned: 'Planned',
  'not-available': 'Not available',
} as const;
export type SyncAnswer = keyof typeof SYNC_ANSWERS;

const SYNC = 'Bank sync';
const FILES = 'Works with statement files';
export const ANY_BANK_STEPS = '/guides/any#files';

type FrameProps = {
  mark: ReactNode;
  name: ReactNode;
  files: ReactNode;
  link: ReactNode;
  place: ReactNode;
  sync: {label: ReactNode; answer: ReactNode} | undefined;
};

const Frame = ({mark, name, files, link, place, sync}: FrameProps) => (
  <li className='finder-row border-t border-rule'>
    <span className='finder-mark'>{mark}</span>
    <p className='finder-name text-row wrap-anywhere text-ink'>{name}</p>
    <p className='finder-files text-detail text-ink'>{files}</p>
    <span className='finder-link'>{link}</span>
    <div className='finder-more text-detail text-ink-quiet'>
      <span className='finder-place'>{place}</span>
      {sync && (
        <>
          <span className='finder-sync'>{sync.label}</span>
          <span className='finder-answer'>{sync.answer}</span>
        </>
      )}
    </div>
  </li>
);

type BankRowProps = {
  name: string;
  place: string;
  logo: string | undefined;
  guide: string | undefined;
  sync: SyncAnswer | undefined;
};

export const BankRow = ({name, place, logo, guide, sync}: BankRowProps) => (
  <Frame
    mark={<BankMarkFace name={name} src={logo} size='way' />}
    name={name}
    files={
      <span className='inline-flex gap-1.5'>
        <Check aria-hidden className='mt-0.5 size-4 shrink-0 icon-stroke text-positive' />
        <span className='self-baseline'>{FILES}</span>
      </span>
    }
    link={
      guide ? (
        <TextLink to={`/guides/${guide}`} aria-label={`View guide for ${name}`}>
          View guide
        </TextLink>
      ) : (
        <TextLink to={ANY_BANK_STEPS} aria-label={`See how for ${name}`}>
          See how
        </TextLink>
      )
    }
    place={place}
    sync={
      sync && {
        label: SYNC,
        answer: (
          <span className={cn(sync === 'available' && 'text-positive')}>{SYNC_ANSWERS[sync]}</span>
        ),
      }
    }
  />
);

export const WaitingRow = ({showsSync}: {showsSync: boolean}) => (
  <Frame
    mark={<LineBone className='size-way-mark' />}
    name={<WordsBone>Deutsche Bank</WordsBone>}
    files={
      <span className='inline-flex gap-1.5'>
        <LineBone className='mt-0.5 size-4' />
        <span className='self-baseline'>
          <WordsBone>{FILES}</WordsBone>
        </span>
      </span>
    }
    link={
      <span className='inline-flex min-h-link items-center text-link'>
        <WordsBone>View guide</WordsBone>
      </span>
    }
    place={<WordsBone>Netherlands</WordsBone>}
    sync={
      showsSync
        ? {
            label: <WordsBone>{SYNC}</WordsBone>,
            answer: <WordsBone>{SYNC_ANSWERS['not-available']}</WordsBone>,
          }
        : undefined
    }
  />
);
