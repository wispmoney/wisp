import {BANK_TRANSACTION_SEARCH_MAX_LENGTH} from '@wisp/contracts';
import {ReceiptText, Search} from 'lucide-react';
import {type ReactNode, useLayoutEffect, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {SearchField} from '@/components/core/field';
import {ListRoom} from '@/components/core/list-room';
import {Mark} from '@/components/core/mark';
import {BELOW_STEP_TOP, PINNED_SEARCH} from '@/components/core/pinned-search';
import {Row} from '@/components/core/row';
import {StateBlock} from '@/components/core/state-block';
import {bringIntoView} from '@/utils/bring-into-view';
import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';

import type {RowsView} from '../utils/import-step';
import {ImportFrame} from './import-frame';

export function RowsWay({
  look,
  icon = <ReceiptText />,
  title,
  detail = 'Search by merchant, date or amount',
  wasLeft,
  onOpen,
}: {
  look: 'way' | 'wrapped';
  icon?: ReactNode;
  title: string;
  detail?: string;
  wasLeft: boolean;
  onOpen: () => void;
}) {
  const way = useRef<HTMLButtonElement>(null);
  const returns = useRef(wasLeft);
  useLayoutEffect(() => {
    if (!returns.current) return;
    returns.current = false;
    way.current!.focus({preventScroll: true});
    bringIntoView(way.current!);
  }, []);
  return (
    <Row
      ref={way}
      look={look}
      leading={<Mark size={look === 'way' ? 'way' : 'bank'} icon={icon} />}
      title={title}
      detail={detail}
      onClick={onOpen}
    />
  );
}

function startOver(list: HTMLElement, pinned: HTMLElement, searches: boolean) {
  const page = list.closest<HTMLElement>('[data-page-scroller]')!;
  const hidden = pinned.getBoundingClientRect().bottom - list.getBoundingClientRect().top;
  if (!searches) list.style.minHeight = '';
  if (hidden <= 0) return;
  if (searches) list.style.minHeight = `${page.clientHeight}px`;
  // WebKit: cuts a scroll position down to whole pixels, so a fraction would leave the pinned field short of its place.
  page.scrollTop -= Math.floor(hidden);
}

export function RowsPage({
  title,
  description,
  total,
  found,
  view,
  typed,
  onType,
  instead,
  hidesSearch = false,
  children,
  end,
  foot,
}: {
  title: string;
  description?: ReactNode;
  total: number;
  found: number | null;
  view: RowsView;
  typed: string;
  onType: (typed: string) => void;
  instead?: ReactNode;
  hidesSearch?: boolean;
  children: ReactNode;
  end: ReactNode;
  foot: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef<HTMLDivElement>(null);
  const [first] = useState(typed);
  const shown = useRef(first);
  useLayoutEffect(() => {
    if (shown.current === typed) return;
    shown.current = typed;
    startOver(box.current!, pinned.current!, typed !== '');
  }, [typed]);
  const clear = () => {
    onType('');
    pinned.current!.querySelector('input')!.focus();
  };
  const isNoMatch = found === 0 && typed.trim() !== '';
  return (
    <ImportFrame
      setupStep={3}
      title={title}
      description={description}
      body={
        <div className={BELOW_STEP_TOP}>
          <div
            ref={pinned}
            data-put-away={hidesSearch ? '' : undefined}
            className={cn(PINNED_SEARCH, 'pb-search-gap', hidesSearch && 'invisible')}
          >
            <SearchField
              label='Merchant, date or amount'
              value={typed}
              maxLength={BANK_TRANSACTION_SEARCH_MAX_LENGTH}
              onChange={(event) => onType(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || !typed) return;
                event.preventDefault();
                clear();
              }}
              onClear={typed ? clear : undefined}
            />
            <p role='status' className='pt-2 font-text text-detail text-ink-quiet tabular-nums'>
              {found === null || typed.trim() === ''
                ? countLabel(total, 'transaction')
                : `${formatCount(found)} of ${countLabel(total, 'transaction')}`}
            </p>
          </div>
          <ListRoom label={title} startsOverWith={typed} placeRef={view.topRef}>
            <div ref={box} className='[overflow-anchor:none]'>
              {instead ??
                (isNoMatch ? (
                  <StateBlock
                    size='section'
                    icon={<Search />}
                    title='No matching transactions'
                    action={
                      <Button variant='text' onClick={clear}>
                        Clear search
                      </Button>
                    }
                  />
                ) : (
                  <>
                    <ul aria-label={title}>{children}</ul>
                    {end}
                  </>
                ))}
            </div>
          </ListRoom>
        </div>
      }
      foot={foot}
    />
  );
}
