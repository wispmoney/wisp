import {Check} from 'lucide-react';
import type {ReactNode} from 'react';

import {TextLink} from '@/components/core/button';
import {BankMarkFace} from '@/features/banking/components/bank-mark-face';

export type RowAnswers = {sync: 'listed' | 'not-listed' | 'hidden'; guide: string | undefined};

type BankRowProps = RowAnswers & {name: string | null; place: string; logo?: string};

export const ANY_FILE = 'Any CSV or Excel export';
const SYNC = 'Bank sync';
const FILES = 'Statement files';

const Answer = ({label, children}: {label: string; children: ReactNode}) => (
  <div className='finder-answer'>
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

export function BankRow({name, place, logo, sync, guide}: BankRowProps) {
  return (
    <li data-sync={sync} className='finder-row border-t border-rule py-2.5'>
      <div className='flex min-w-0 items-center gap-3.5'>
        <BankMarkFace name={name ?? ''} src={logo} size='way' />
        <div className='min-w-0'>
          <p className='text-row wrap-anywhere text-ink'>{name ?? 'Another bank'}</p>
          <p className='text-detail text-ink-quiet'>{place}</p>
        </div>
      </div>
      {sync !== 'hidden' && (
        <Answer label={SYNC}>
          {sync === 'listed' ? (
            <span className='inline-flex items-center gap-1.5 text-link text-positive'>
              <Check aria-hidden className='size-4 shrink-0 icon-stroke' />
              Listed
            </span>
          ) : (
            <span className='text-link text-ink-quiet'>Not listed</span>
          )}
        </Answer>
      )}
      <Answer label={FILES}>
        {guide ? (
          <TextLink to={`/guides/${guide}`} aria-label={`View guide for ${name}`}>
            View guide
          </TextLink>
        ) : (
          <TextLink to='/guides/any#files'>{ANY_FILE}</TextLink>
        )}
      </Answer>
    </li>
  );
}
