import {type ReactNode, useId} from 'react';

import {Figure, FigureRoom} from '@/components/core/figure';
import {LineBone} from '@/components/core/line-bone';
import {Row} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import {ScrollArea} from '@/components/core/scroll-area';
import {SectionHeading} from '@/components/core/section-heading';
import {ShareBar} from '@/components/core/share-bar';
import {useWide} from '@/components/core/use-wide';
import {useAccountName} from '@/features/banking/api/use-account-names';
import type {AccountEntry} from '@/features/banking/utils/account-groups';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import {mixRow} from '../hooks/use-opened-account';
import {type AccountMix, mixParts, mixTones, shareText} from '../utils/account-mix';

const NAME = 'Where your money is';
const DOT = 'size-2.5 shrink-0 rounded-full';
const NO_FIGURE = '—';
const ROW_WORDS = [{title: 'Example account', value: '50.0%'}];

function MixSection({bar, children}: {bar: ReactNode; children: ReactNode}) {
  const wide = useWide();
  const nameId = useId();
  return (
    <section
      aria-labelledby={nameId}
      className='wide:flex wide:max-h-side-height wide:flex-col short:max-h-none'
    >
      <SectionHeading id={nameId} title={NAME} />
      {bar && <div className='pt-1 pb-2'>{bar}</div>}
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

function Dot({tone}: {tone: string | undefined}) {
  return <span aria-hidden className={DOT} style={{backgroundColor: tone}} />;
}

export function MoneyMix({
  mix: {currency, hasShares, counted, left},
  onOpen,
}: {
  mix: AccountMix;
  onOpen: (accountId: string) => void;
}) {
  const nameOf = useAccountName();
  const tones = mixTones(counted.length);
  const figures = counted.map(({cents, tenths, share}) =>
    hasShares ? shareText(tenths, share) : centsMoney(cents, currency),
  );
  const row = (
    {account}: AccountEntry,
    {figure, tone, reason}: {figure: string; tone?: string; reason?: string},
  ) => (
    <li key={account.id} data-testid={mixRow(account.id)}>
      <Row
        look='wrapped'
        leading={hasShares && <Dot tone={tone} />}
        title={<bdi>{nameOf(account)}</bdi>}
        detail={reason}
        value={
          <Figure size='amount' longest={{text: figure}}>
            {figure}
          </Figure>
        }
        onClick={() => onOpen(account.id)}
      />
    </li>
  );
  return (
    <MixSection bar={hasShares && <ShareBar filled={1} parts={mixParts({counted})} />}>
      <FigureRoom as='column' longest={longestOf(figures.map((text) => ({text})))}>
        <RowList>
          {counted.map(({entry}, index) =>
            row(entry, {figure: figures[index], tone: tones[index]}),
          )}
          {left.map(({entry, reason}) => row(entry, {figure: NO_FIGURE, reason}))}
        </RowList>
      </FigureRoom>
    </MixSection>
  );
}

export function MoneyMixBones({count, hasShares}: {count: number; hasShares: boolean}) {
  return (
    <MixSection bar={hasShares && <LineBone className='h-share-bar' />}>
      <RowBones count={count} look='wrapped' marked={hasShares} dotted rows={ROW_WORDS} />
    </MixSection>
  );
}
