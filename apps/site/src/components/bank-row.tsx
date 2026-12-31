import {Check} from 'lucide-react';
import type {ReactNode} from 'react';

import {TextLink} from '@/components/core/button';
import {LineBone, WordsBone} from '@/components/core/line-bone';
import {BankMarkFace} from '@/features/banking/components/bank-mark-face';

export type RowAnswers = {sync: 'listed' | 'not-listed' | 'hidden'; guide: string | undefined};

type BankRowProps = RowAnswers & {name: string | null; place: string; logo?: string};

const ANY_FILE = 'Any CSV or Excel export';
const SYNC = 'Bank sync';
const FILES = 'Statement files';

type AnswerProps = {label: string; links?: boolean; children: ReactNode};

const Answer = ({label, links = false, children}: AnswerProps) => (
  <div className='finder-answer' data-links={links || undefined}>
    <span className='finder-label text-detail text-ink-quiet'>{label}</span>
    {children}
  </div>
);

export const AnswerHeads = ({sync, soon}: {sync: RowAnswers['sync']; soon: boolean}) => (
  <div
    aria-hidden
    data-sync={sync}
    className='finder-row finder-heads pb-3 text-group text-ink-quiet'
  >
    <span>Bank</span>
    {sync !== 'hidden' && <span>{`${SYNC} · ${soon ? 'Coming soon' : 'Plus'}`}</span>}
    <span>{`${FILES} · Free`}</span>
  </div>
);

type FrameProps = {
  sync: RowAnswers['sync'];
  mark: ReactNode;
  name: ReactNode;
  place: ReactNode;
  answer: ReactNode;
  files: ReactNode;
};

const Frame = ({sync, mark, name, place, answer, files}: FrameProps) => (
  <li data-sync={sync} className='finder-row border-t border-rule py-2.5'>
    <div className='flex min-w-0 items-center gap-3.5'>
      {mark}
      <div className='min-w-0'>
        <p className='text-row wrap-anywhere text-ink'>{name}</p>
        <p className='text-detail text-ink-quiet'>{place}</p>
      </div>
    </div>
    {sync !== 'hidden' && <Answer label={SYNC}>{answer}</Answer>}
    <Answer label={FILES} links>
      {files}
    </Answer>
  </li>
);

export const BankRow = ({name, place, logo, sync, guide}: BankRowProps) => (
  <Frame
    sync={sync}
    mark={<BankMarkFace name={name ?? ''} src={logo} size='way' />}
    name={name ?? 'Another bank'}
    place={place}
    answer={
      sync === 'listed' ? (
        <span className='inline-flex items-center gap-1.5 text-link text-positive'>
          <Check aria-hidden className='size-4 shrink-0 icon-stroke' />
          Listed
        </span>
      ) : (
        <span className='text-link text-ink-quiet'>Not listed</span>
      )
    }
    files={
      guide ? (
        <TextLink to={`/guides/${guide}`} aria-label={`View guide for ${name}`}>
          View guide
        </TextLink>
      ) : (
        <TextLink to='/guides/any#files'>{ANY_FILE}</TextLink>
      )
    }
  />
);

const WaitingAnswer = ({children}: {children: string}) => (
  <span className='text-link'>
    <WordsBone>{children}</WordsBone>
  </span>
);

export const WaitingRow = ({sync}: Pick<RowAnswers, 'sync'>) => (
  <Frame
    sync={sync}
    mark={<LineBone className='size-way-mark' />}
    name={<WordsBone>Name of a bank</WordsBone>}
    place={<WordsBone>Its country</WordsBone>}
    answer={<WaitingAnswer>Not listed</WaitingAnswer>}
    files={<WaitingAnswer>View guide</WaitingAnswer>}
  />
);
