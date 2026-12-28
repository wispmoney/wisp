import {useNavigate} from '@tanstack/react-router';
import {BANK_TRANSACTION_SEARCH_MAX_LENGTH} from '@wisp/contracts';
import {ArrowRight} from 'lucide-react';
import {type KeyboardEvent, type MouseEvent, useRef, useState} from 'react';

import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {SearchField} from '@/components/core/field';
import {Layer} from '@/components/core/layer';
import {RowLink} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import {ADD_DATA_PATH} from '@/features/add-data/utils/add-data-address';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {TransactionLinks} from '@/features/transactions/components/transaction-links';
import {countLabel} from '@/features/transactions/utils/lines';
import {useLocalDate} from '@/hooks/use-local-date';
import {opensNewTab} from '@/utils/opens-new-tab';

import {TRANSACTIONS, useFound, useRecentTransactions} from '../api/use-found';
import {type FoundPage, findPages} from '../utils/find-pages';
import {moveAmongRows} from '../utils/row-keys';
import {ResultGroup} from './result-group';

export type SearchPanelProps = {
  open: boolean;
  opener: HTMLElement | null;
  startText: string;
  onClose: () => void;
};

type Matches = {pages: number; merchants: number; transactions: number};

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

function spokenMatches({pages, merchants, transactions}: Matches) {
  const kinds = [
    pages > 0 && counted(pages, 'page'),
    merchants > 0 && counted(merchants, 'merchant'),
    transactions > 0 && countLabel(transactions),
  ];
  return kinds.filter(Boolean).join(', ') || 'No matches';
}

export function SearchPanel({
  open,
  opener,
  startText,
  pages,
  onClose,
}: SearchPanelProps & {pages: readonly FoundPage[]}) {
  const [text, setText] = useState(startText);
  const query = text.trim();
  const isSearching = query !== '';
  const today = useLocalDate();
  const navigate = useNavigate();
  const field = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const recent = useRecentTransactions(open && !isSearching);
  const {transactions, merchants, areMerchantsLate} = useFound(query);
  const foundPages = findPages(pages, query);

  const recentFailure = recent.answer ? undefined : recent.failure;
  const shown = isSearching ? transactions.shown : recent.answer;
  const failure = isSearching ? transactions.failure : recentFailure;
  const rows = shown?.transactions.slice(0, TRANSACTIONS) ?? [];
  const matches = transactions.now &&
    merchants.now && {
      pages: foundPages.length,
      merchants: merchants.now.total,
      transactions: transactions.now.total,
    };
  const foundNothing = matches && Object.values(matches).every((count) => count === 0);
  const all = isSearching ? {search: query} : {};
  const openAll = (event: KeyboardEvent) => {
    event.preventDefault();
    const firstRow = results.current!.querySelector('a');
    if (transactions.now?.total === 0 && isSearching) return firstRow?.click();
    onClose();
    void navigate({to: '/transactions', search: all});
  };
  const pressKey = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const isInField = event.target instanceof HTMLInputElement;
    if (isInField && event.key === 'Enter' && !event.repeat) openAll(event);
    else moveAmongRows(event, results.current);
  };
  const clear = () => {
    setText('');
    field.current!.focus();
  };
  const closeAfterLink = (event: MouseEvent) => {
    if ((event.target as Element).closest('a') && !opensNewTab(event)) onClose();
  };

  const merchantGroup = isSearching && <Merchants {...merchants} isAlone={!transactions.failure} />;

  return (
    <div role='presentation' className='contents' onKeyDown={pressKey}>
      <Layer
        tall
        centred
        open={open}
        title='Search'
        opener={opener}
        onClose={onClose}
        search={
          <SearchField
            ref={field}
            label='Search'
            placeholder='Transactions, merchants, pages'
            value={text}
            maxLength={BANK_TRANSACTION_SEARCH_MAX_LENGTH}
            autoComplete='off'
            enterKeyHint='search'
            onChange={(event) => setText(event.target.value)}
            onClear={text ? clear : undefined}
          />
        }
      >
        <p role='status' className='sr-only'>
          {isSearching && matches && spokenMatches(matches)}
        </p>
        <div ref={results} role='presentation' onClick={closeAfterLink}>
          {foundPages.length > 0 && (
            <ResultGroup name='Pages'>
              <ul>
                {foundPages.map(({label, icon: Icon, isIn, ...link}) => (
                  <li key={label}>
                    <RowLink
                      look='place'
                      {...link}
                      leading={<Icon aria-hidden />}
                      title={label}
                      detail={isIn}
                    />
                  </li>
                ))}
              </ul>
            </ResultGroup>
          )}
          {!areMerchantsLate && merchantGroup}
          {foundNothing && (
            <p className='py-4 font-text text-copy text-balance wrap-anywhere text-ink-quiet'>
              {`No matches for "${query}". Try a merchant, note, date or exact amount.`}
            </p>
          )}
          {(failure || !shown || rows.length > 0) && !foundNothing && (
            <ResultGroup
              name={isSearching ? 'Transactions' : 'Recent transactions'}
              note={
                isSearching && shown && shown.total > rows.length && !failure
                  ? `${shown.total.toLocaleString()} in all`
                  : undefined
              }
            >
              {failure && (
                <FailedLoad size='line' title="Couldn't load transactions" failure={failure} />
              )}
              {!failure && !shown && <RowBones count={TRANSACTIONS} />}
              {!failure && shown && (
                <TransactionLinks
                  transactions={rows}
                  today={today}
                  linkTo={(transactionId) => ({to: '/transactions', search: {transactionId}})}
                />
              )}
            </ResultGroup>
          )}
          {!isSearching && shown?.total === 0 && (
            <div className='py-4 font-text text-copy text-ink-quiet'>
              <p className='text-balance'>No transactions yet. Add data to find them here.</p>
              <TextLink to={ADD_DATA_PATH}>Add data</TextLink>
            </div>
          )}
          {rows.length > 0 && !failure && (
            <div className='mt-2 flex justify-center border-t border-rule pt-1'>
              <TextLink to='/transactions' search={all}>
                {isSearching ? 'See results in Transactions' : 'View all transactions'}
                <ArrowRight aria-hidden />
              </TextLink>
            </div>
          )}
          {areMerchantsLate && merchantGroup}
        </div>
      </Layer>
    </div>
  );
}

function Merchants({
  shown,
  failure,
  isAwaited,
  isAlone,
}: ReturnType<typeof useFound>['merchants'] & {isAlone: boolean}) {
  if (failure)
    return (
      isAlone && (
        <ResultGroup name='Merchants'>
          <FailedLoad size='line' title="Couldn't load merchants" failure={failure} />
        </ResultGroup>
      )
    );
  if (!shown)
    return (
      isAwaited && (
        <ResultGroup name='Merchants'>
          <RowBones count={1} />
        </ResultGroup>
      )
    );
  if (shown.merchants.length === 0) return null;
  return (
    <ResultGroup name='Merchants'>
      <RowList>
        {shown.merchants.map((merchant) => (
          <li key={merchant.id} className='@container/rows min-h-row'>
            <RowLink
              look='list'
              to='/trends'
              search={{merchant: merchant.id}}
              leading={<MerchantMark merchant={merchant} />}
              title={merchant.name}
              detail={countLabel(merchant.count)}
            />
          </li>
        ))}
      </RowList>
    </ResultGroup>
  );
}
