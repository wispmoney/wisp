import {type BankTransactionCategory, TAG_COLORS} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {LogoMark} from '@/components/core/mark';
import {CategoryMark, MerchantMark, PaymentMark} from '@/features/banking/components/merchant-mark';
import {TagMark} from '@/features/banking/components/tag-mark';
import {PICKABLE_CATEGORIES} from '@/features/banking/utils/bank-transaction-category-meta';

import {Chapter, Specimen, Specimens} from './parts';
import {type SampleLogo, sampleLogoUrl} from './sample-logos';

const LOGOS: SampleLogo[] = ['stripes', 'diamond', 'steps', 'moons', 'corner', 'wide'];
const WHITE_LOGO =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="white"/><circle cx="32" cy="32" r="14"/></svg>';

const payment = (category: BankTransactionCategory | null) => ({
  category,
  cashFlowTreatment: 'EXPENSE' as const,
  merchantLogoUrl: null,
});
const merchant = (name: string, mainCategory: BankTransactionCategory | null) => ({
  name,
  mainCategory,
  logoUrl: null,
});

const Marks = ({children}: {children: ReactNode}) => (
  <div className='flex flex-wrap items-center gap-2'>{children}</div>
);

export function MarkParts() {
  return (
    <Chapter id='marks' title='Marks'>
      <Specimens>
        <Specimen state='Logos, one of them white'>
          <Marks>
            <LogoMark data-sample='mark-logo' src={WHITE_LOGO} />
            {LOGOS.map((logo) => (
              <LogoMark key={logo} src={sampleLogoUrl(logo)} />
            ))}
          </Marks>
        </Specimen>
        <Specimen state='Without any category: a payment, an own transfer, a merchant, and a name of signs only'>
          <Marks>
            <span data-sample='mark-payment-neutral'>
              <PaymentMark transaction={payment(null)} />
            </span>
            <PaymentMark transaction={{...payment(null), cashFlowTreatment: 'INTERNAL'}} />
            <span data-sample='mark-merchant-neutral'>
              <MerchantMark merchant={merchant('* 7-example', null)} />
            </span>
            <MerchantMark merchant={merchant('***', null)} />
          </Marks>
        </Specimen>
        <Specimen state='Payments without a logo'>
          <Marks>
            <span data-sample='mark-payment'>
              <PaymentMark transaction={payment('GROCERIES')} />
            </span>
            {PICKABLE_CATEGORIES.map((category) => (
              <PaymentMark key={category} transaction={payment(category)} />
            ))}
          </Marks>
        </Specimen>
        <Specimen state='Merchants without a logo'>
          <Marks>
            <span data-sample='mark-merchant'>
              <MerchantMark merchant={merchant('Example Market', 'GROCERIES')} />
            </span>
            {PICKABLE_CATEGORIES.map((category, index) => (
              <MerchantMark
                key={category}
                merchant={merchant(String.fromCodePoint(65 + index), category)}
              />
            ))}
          </Marks>
        </Specimen>
        <Specimen state='A merchant in every size'>
          <Marks>
            {(['cell', 'effect', 'choice', 'preview', 'row', 'identity'] as const).map((size) => (
              <MerchantMark key={size} merchant={merchant('Wide', 'SHOPPING')} size={size} />
            ))}
          </Marks>
        </Specimen>
        <Specimen state='Categories by name only'>
          <Marks>
            {PICKABLE_CATEGORIES.map((category) => (
              <CategoryMark key={category} transaction={payment(category)} size='row' />
            ))}
          </Marks>
        </Specimen>
        <Specimen state='Tags'>
          <Marks>
            <span data-sample='mark-tag'>
              <TagMark color='blue' size='row' />
            </span>
            {TAG_COLORS.map((color) => (
              <TagMark key={color} color={color} />
            ))}
          </Marks>
        </Specimen>
      </Specimens>
    </Chapter>
  );
}
