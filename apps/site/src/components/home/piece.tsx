import type {BankTransactionCategory} from '@wisp/contracts';
import type {ComponentProps, ReactNode} from 'react';

import {LogoMark, type MarkSize} from '@/components/core/mark';
import {PreviewRow} from '@/components/core/preview-row';
import {CategoryMark, PaymentMark} from '@/features/banking/components/merchant-mark';
import {cn} from '@/utils/cn';

import {shopLogo} from '../../logos/logos';
import {startsAt} from './starts-at';

export const CategoryAlone = ({category}: {category: BankTransactionCategory}) => (
  <CategoryMark transaction={{category, cashFlowTreatment: 'EXPENSE'}} size='preview' />
);

type ShopMarkProps = {name: string; category: BankTransactionCategory; size?: MarkSize};

export function ShopMark({name, category, size = 'preview'}: ShopMarkProps) {
  const logo = shopLogo(name);
  return logo ? (
    <LogoMark src={logo} size={size} />
  ) : (
    <PaymentMark
      transaction={{merchantLogoUrl: null, category, cashFlowTreatment: 'EXPENSE'}}
      size={size}
    />
  );
}

type PieceProps = ComponentProps<'div'> & {at: number};

export const Piece = ({at, className, ...props}: PieceProps) => (
  <div
    data-arrives
    style={startsAt(at)}
    className={cn('rounded-site-row site-piece', className)}
    {...props}
  />
);

export const RowPiece = ({at, ...row}: {at: number} & ComponentProps<typeof PreviewRow>) => (
  <Piece at={at} className='px-site-piece-side'>
    <PreviewRow {...row} />
  </Piece>
);

type NoteProps = {at: number; mark: ReactNode; title: string; detail: string};

export const NotePiece = ({at, mark, title, detail}: NoteProps) => (
  <Piece
    at={at}
    className='flex min-h-preview-row items-center gap-2.5 px-site-piece-side py-2 text-preview text-ink'
  >
    {mark}
    <span className='min-w-0 flex-1 text-pretty'>
      {title}
      <span className='mt-0.75 block text-detail text-ink-quiet'>{detail}</span>
    </span>
  </Piece>
);
