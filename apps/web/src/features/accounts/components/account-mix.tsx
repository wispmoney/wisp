import {type ReactNode, useId} from 'react';

import {Figure, FigureRoom} from '@/components/core/figure';
import {ShareBar} from '@/components/core/meter';
import {Row} from '@/components/core/row';
import {type BoneRows, RowBones} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import {ScrollArea} from '@/components/core/scroll-area';
import {SectionHeading} from '@/components/core/section-heading';
import {useWide} from '@/components/core/use-wide';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {BankMark} from '@/features/banking/components/bank-mark';
import type {AccountEntry} from '@/features/banking/utils/account-groups';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import {mixRow} from '../hooks/use-opened-account';
import {type AccountMix, shareText} from '../utils/account-mix';

const NAME = 'Where your money is';
const NO_FIGURE = '—';
const ROW_WORDS: BoneRows = [{title: 'Example account', value: '50.0%'}];

function MixSection({children}: {children: ReactNode}) {
  const wide = useWide();
  const nameId = useId();
  return (
    <section
      aria-labelledby={nameId}
      className='wide:flex wide:max-h-side-height wide:flex-col short:max-h-none'
    >
      <SectionHeading id={nameId} title={NAME} />
      {wide ? (
        <ScrollArea
          isBesidePage
          data-side-scroller=''
          label={NAME}
          className='-mx-3 min-h-0 flex-1'
          viewportClassName='px-3 pb-3'
        >
          {children}
        </ScrollArea>
      ) : (
        children
      )}
    </section>
  );
}

export function MoneyMix({
  mix: {currency, hasShares, counted, left},
  onOpen,
}: {
  mix: AccountMix;
  onOpen: (accountId: string) => void;
}) {
  const nameOf = useAccountName();
  const artwork = useBankArtwork([...counted, ...left].map(({entry}) => entry.account.bankName));
  const shown = counted.map(({entry, cents, tenths, share}) => ({
    entry,
    share,
    figure: hasShares ? shareText(tenths, share) : centsMoney(cents, currency),
  }));
  const row = (
    {account, connection}: AccountEntry,
    {figure, detail}: {figure: string; detail: ReactNode},
  ) => (
    <li key={account.id} data-testid={mixRow(account.id)}>
      <Row
        look='wrapped'
        leading={
          <BankMark
            size='row'
            name={account.bankName}
            artwork={artwork(account.bankName, connection)}
          />
        }
        title={<bdi>{nameOf(account)}</bdi>}
        detail={detail}
        value={
          <span className={hasShares ? 'inline-block min-w-13' : undefined}>
            <Figure size='amount' longest={{text: figure}}>
              {figure}
            </Figure>
          </span>
        }
        onClick={() => onOpen(account.id)}
      />
    </li>
  );
  return (
    <MixSection>
      <FigureRoom as='column' longest={longestOf(shown.map(({figure}) => ({text: figure})))}>
        <RowList>
          {shown.map(({entry, share, figure}) =>
            row(entry, {
              figure,
              detail: hasShares && (
                <span className='block pt-1 pb-0.5'>
                  <ShareBar share={share} tone='ink' />
                </span>
              ),
            }),
          )}
          {left.map(({entry, reason}) => row(entry, {figure: NO_FIGURE, detail: reason}))}
        </RowList>
      </FigureRoom>
    </MixSection>
  );
}

export function MoneyMixBones({count, hasShares}: {count: number; hasShares: boolean}) {
  return (
    <MixSection>
      <RowBones count={count} look='wrapped' barred={hasShares} rows={ROW_WORDS} />
    </MixSection>
  );
}
