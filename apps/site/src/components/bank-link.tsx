import {ChevronRight} from 'lucide-react';
import type {ReactNode, Ref} from 'react';

import {LineBone, WordsBone} from '@/components/core/line-bone';
import {BankMarkFace} from '@/features/banking/components/bank-mark-face';
import {cn} from '@/utils/cn';

import type {FinderBank} from '../banks/finder-banks';

export const ANY_BANK = '/guides/any';
const ANY_BANK_WITH_SYNC = '/guides/bank-sync';
const ROW = 'flex min-h-14.5 items-center gap-3.5 py-2 text-site-row';

type RowProps = {mark: ReactNode; name: ReactNode; detail: ReactNode};

const Row = ({mark, name, detail}: RowProps) => (
  <>
    {mark}
    <span className='min-w-0 flex-1 wrap-anywhere'>
      <span className='block'>{name}</span>
      {detail && <span className='block text-detail text-ink-quiet'>{detail}</span>}
    </span>
  </>
);

const waysToAdd = (hasSync: boolean) =>
  hasSync ? 'Bank sync and statement files' : 'Statement files';

type BankLinkProps = {
  bank: FinderBank;
  name?: string;
  place?: string;
  hasSync: boolean;
  showsSync: boolean;
  linkRef?: Ref<HTMLAnchorElement>;
};

export function BankLink(props: BankLinkProps) {
  const {bank, name = bank.name, place, hasSync, showsSync, linkRef} = props;
  const general = hasSync ? ANY_BANK_WITH_SYNC : ANY_BANK;
  return (
    <li className='border-b border-rule'>
      <a
        ref={linkRef}
        className={cn('site-link text-ink', ROW)}
        href={bank.guide ? `/guides/${bank.guide}` : general}
      >
        <Row
          mark={<BankMarkFace name={name} src={bank.logo} />}
          name={name}
          detail={[place, showsSync && waysToAdd(hasSync)].filter(Boolean).join(' · ')}
        />
        <ChevronRight aria-hidden className='size-4.5 shrink-0 text-ink-quiet' />
      </a>
    </li>
  );
}

export const WaitingBank = ({showsSync}: Pick<BankLinkProps, 'showsSync'>) => (
  <li className={cn('border-b border-rule', ROW)}>
    <Row
      mark={<LineBone className='size-bank-mark' />}
      name={<WordsBone>Deutsche Bank</WordsBone>}
      detail={<WordsBone>{`Germany${showsSync ? ` · ${waysToAdd(true)}` : ''}`}</WordsBone>}
    />
  </li>
);
