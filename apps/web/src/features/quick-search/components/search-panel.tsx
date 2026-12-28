import {useNavigate} from '@tanstack/react-router';
import {BANK_TRANSACTION_SEARCH_MAX_LENGTH} from '@wisp/contracts';
import {ArrowRight} from 'lucide-react';
import {type KeyboardEvent, type MouseEvent, useRef, useState} from 'react';

import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {SearchField} from '@/components/core/field';
import {Layer} from '@/components/core/layer';
import {RowLink} from '@/components/core/row';
import {RowBones, type RowWords} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import {pageHeading} from '@/components/shared/page-status';
import {ADD_DATA_PATH} from '@/features/add-data/utils/add-data-address';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {TransactionLinks} from '@/features/transactions/components/transaction-links';
import {transactionCount} from '@/features/transactions/utils/lines';
import {useLocalDate} from '@/hooks/use-local-date';
import {withoutIbans} from '@/utils/account-numbers';
import {countLabel} from '@/utils/count-label';
import {isShown} from '@/utils/is-shown';
import {opensNewTab} from '@/utils/opens-new-tab';

import {type Found, TRANSACTIONS, isNothing, useFound} from '../api/use-found';
import {type FoundPage, findPages} from '../utils/find-pages';
import {moveAmongRows} from '../utils/row-keys';
import {ResultGroup} from './result-group';

export type SearchPanelProps = {
  open: boolean;
  opener: HTMLElement | null;
  startText: string;
  onClose: () => void;
  onClosed: () => void;
};

const GREY_MERCHANT: RowWords[] = [{title: 'Example Market', detail: '20 transactions'}];

const isHidden = (opener: HTMLElement | null) => !!opener?.isConnected && !isShown(opener);

function spokenMatches({pages, merchants, transactions}: Found) {
  const counts = [
    {count: pages.length, one: 'page'},
    {count: merchants?.total, one: 'merchant'},
    {count: transactions?.total, one: 'transaction'},
  ];
  const matches = counts.flatMap(({count, one}) => (count ? [countLabel(count, one)] : []));
  if (matches.length) return matches.join(', ');
  if (!transactions) return merchants && 'No merchants match';
  return merchants ? 'No matches' : 'No transactions match';
}

export function SearchPanel({
  open,
  opener,
  startText,
  pages,
  onClose,
  onClosed,
}: SearchPanelProps & {pages: readonly FoundPage[]}) {
  const [text, setText] = useState(startText);
  const query = text.trim();
  const today = useLocalDate();
  const navigate = useNavigate();
  const field = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const found = useFound(query, findPages(pages, query), open);

  const isSearching = found.text !== '';
  const isOfEarlierText = found.text !== query;
  const {transactions, transactionsFailure, merchantsFailure} = found;
  const rows = transactions?.transactions.slice(0, TRANSACTIONS) ?? [];
  const haveBothFailed = Boolean(transactionsFailure && merchantsFailure);
  const all = query === '' ? {} : {search: query};

  const openFromField = (event: KeyboardEvent) => {
    event.preventDefault();
    const hasNoTransaction = isSearching && !isOfEarlierText && transactions?.total === 0;
    const firstRow = hasNoTransaction && results.current!.querySelector('a');
    if (firstRow) return firstRow.click();
    if (hasNoTransaction && isNothing(found)) return;
    onClose();
    void navigate({to: '/transactions', search: all});
  };
  const pressKey = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const isInField = event.target instanceof HTMLInputElement;
    if (isInField && event.key === 'Enter' && !event.repeat) openFromField(event);
    else moveAmongRows(event, isOfEarlierText ? null : results.current);
  };
  const clear = () => {
    setText('');
    field.current!.focus();
  };
  const refuseEarlierByKey = (event: MouseEvent) => {
    const isByKey = event.detail === 0;
    if (!isOfEarlierText || !isByKey) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const closeAfterLink = (event: MouseEvent) => {
    if ((event.target as Element).closest('a') && !opensNewTab(event)) onClose();
  };
  const retryBoth = () => Promise.all([transactionsFailure?.retry(), merchantsFailure?.retry()]);

  const merchantGroup = isSearching && !haveBothFailed && <Merchants {...found} />;

  return (
    <div role='presentation' className='contents' onKeyDown={pressKey}>
      <Layer
        tall
        centred
        open={open}
        title='Search'
        opener={opener}
        returnTo={() => (isHidden(opener) ? (pageHeading() ?? null) : opener)}
        onClose={onClose}
        onClosed={onClosed}
        search={
          <SearchField
            ref={field}
            label='Search pages, merchants and transactions'
            placeholder='Search'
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
          {isSearching && !isOfEarlierText && found.isAnswered && spokenMatches(found)}
        </p>
        <div
          ref={results}
          role='presentation'
          onClickCapture={refuseEarlierByKey}
          onClick={closeAfterLink}
        >
          {found.pages.length > 0 && (
            <ResultGroup name='Pages'>
              <RowList>
                {found.pages.map(({label, icon: Icon, isIn, ...link}) => (
                  <li key={label} className='@container/rows min-h-row'>
                    <RowLink
                      look='list'
                      {...link}
                      leading={
                        <span className='grid size-mark shrink-0 place-items-center text-ink-soft [&_svg]:size-4.5 [&_svg]:icon-stroke'>
                          <Icon aria-hidden />
                        </span>
                      }
                      title={label}
                      detail={isIn}
                    />
                  </li>
                ))}
              </RowList>
            </ResultGroup>
          )}
          {!found.areMerchantsLast && merchantGroup}
          {isNothing(found) && (
            <p className='py-4 font-text text-copy text-balance wrap-anywhere text-ink-quiet'>
              {`No matches for "${found.text}". Try a merchant, note, date or exact amount.`}
            </p>
          )}
          {transactions?.total !== 0 && (
            <ResultGroup
              name={isSearching ? 'Transactions' : 'Recent transactions'}
              note={
                isSearching && transactions && transactions.total > rows.length
                  ? `${transactions.total.toLocaleString()} in all`
                  : undefined
              }
            >
              {transactionsFailure && (
                <FailedLoad
                  size='line'
                  title={
                    haveBothFailed
                      ? "Couldn't load transactions and merchants"
                      : "Couldn't load transactions"
                  }
                  failure={
                    haveBothFailed
                      ? {error: transactionsFailure.error, retry: retryBoth}
                      : transactionsFailure
                  }
                />
              )}
              {!transactionsFailure && !transactions && <RowBones count={TRANSACTIONS} />}
              {transactions && (
                <TransactionLinks
                  transactions={rows}
                  today={today}
                  linkTo={(transactionId) => ({to: '/transactions', search: {transactionId}})}
                />
              )}
            </ResultGroup>
          )}
          {!isSearching && transactions?.total === 0 && (
            <div className='py-4 font-text text-copy text-ink-quiet'>
              <p className='text-balance'>No transactions yet. Add data to find them here.</p>
              <TextLink to={ADD_DATA_PATH}>Add data</TextLink>
            </div>
          )}
          {rows.length > 0 && (
            <div className='mt-2 flex justify-center border-t border-rule pt-1'>
              <TextLink to='/transactions' search={all}>
                <span className='[gap:inherit] text-center text-balance'>
                  {isSearching ? 'See results in ' : 'View all '}
                  <span className='inline-flex items-center [gap:inherit]'>
                    {isSearching ? 'Transactions' : 'transactions'}
                    <ArrowRight aria-hidden />
                  </span>
                </span>
              </TextLink>
            </div>
          )}
          {found.areMerchantsLast && merchantGroup}
        </div>
      </Layer>
    </div>
  );
}

function Merchants({merchants, merchantsFailure, greyMerchants}: Found) {
  const count = merchants?.merchants.length ?? greyMerchants;
  if (count === 0 && !merchantsFailure) return null;
  return (
    <ResultGroup name='Merchants'>
      {merchantsFailure && (
        <FailedLoad size='line' title="Couldn't load merchants" failure={merchantsFailure} />
      )}
      {!merchantsFailure && !merchants && <RowBones count={count} rows={GREY_MERCHANT} />}
      {merchants && (
        <RowList>
          {merchants.merchants.map((merchant) => (
            <li key={merchant.id} className='@container/rows min-h-row'>
              <RowLink
                look='list'
                to='/trends'
                search={{merchant: merchant.id}}
                leading={<MerchantMark merchant={merchant} />}
                title={withoutIbans(merchant.name)}
                detail={transactionCount(merchant.count)}
              />
            </li>
          ))}
        </RowList>
      )}
    </ResultGroup>
  );
}
