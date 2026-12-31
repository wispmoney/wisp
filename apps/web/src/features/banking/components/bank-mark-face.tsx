import {Building2} from 'lucide-react';
import {type Ref, useState} from 'react';

import {cn} from '@/utils/cn';

import {bankInitials} from '../utils/mark-letter';

const SIZES = {
  row: {mark: 'size-mark text-bank-mark', image: 'p-mark-logo'},
  bank: {mark: 'size-bank-mark text-bank-mark', image: 'p-1.25'},
  way: {mark: 'size-way-mark text-nav-title', image: 'p-1.75'},
  identity: {
    mark: 'size-identity-mark text-nav-title wide:size-identity-mark-wide',
    image: 'p-2',
  },
} as const;

export type BankMarkSize = keyof typeof SIZES;

type BankMarkFaceProps = {
  ref?: Ref<HTMLSpanElement>;
  name: string;
  src?: string;
  size?: BankMarkSize;
};

export function BankMarkFace({ref, name, src, size = 'bank'}: BankMarkFaceProps) {
  const [failed, setFailed] = useState<string>();
  return (
    <span
      ref={ref}
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface font-text font-semibold text-ink-soft has-[img]:bg-bank-mark-plate',
        SIZES[size].mark,
      )}
      aria-hidden
      data-testid='account-bank-logo'
    >
      {src && src !== failed ? (
        <img
          key={src}
          src={src}
          alt=''
          className={cn('size-full object-contain', SIZES[size].image)}
          loading='lazy'
          referrerPolicy='no-referrer'
          onError={() => setFailed(src)}
        />
      ) : (
        (bankInitials(name) ?? <Building2 className='size-4' />)
      )}
    </span>
  );
}
