import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {ChoiceStep} from '@/components/core/choice';
import {Layer} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {listTotalsQueryOptions} from '@/features/banking/api/use-bank-transaction-ledger';
import {isDefaultSort, sortLabel} from '@/features/banking/utils/bank-transaction-sort';
import {isFilterSet} from '@/features/banking/utils/drill-filters';
import {showTransactionsLabel} from '@/features/banking/utils/transaction-filter-list';
import {useDebouncedValue} from '@/hooks/use-debounced-value';

import {useBankTransactionFilterLabels} from '../hooks/use-bank-transaction-filter-labels';
import {
  type AmountText,
  type Filters,
  type Sort,
  amountTextOf,
  datesError,
  readAmountText,
} from '../utils/drafts';
import {FACETS, type Facet} from '../utils/facets';
import {
  AccountPane,
  AmountPane,
  CategoryPane,
  DatesPane,
  MerchantPane,
  SortPane,
  SourcePane,
  TagsPane,
  TypePane,
} from './filter-facets';

const MAIN: Facet[] = [
  'date',
  'merchantGroup',
  'categories',
  'amount',
  'bankAccountIds',
  'cashFlows',
  'tagIds',
];
const MORE: Facet[] = ['categorySources', 'sort'];

type FiltersLayerProps = {
  open: boolean;
  direct?: Facet;
  opener: HTMLElement | null;
  filters: Filters;
  sort: Sort;
  today: string;
  onApply: (filters: Filters, sort: Sort) => void;
  onClose: () => void;
};

const cleared = (facet: Facet): Partial<Filters> => (facet === 'sort' ? {} : {[facet]: undefined});

export function FiltersLayer({
  open,
  direct,
  opener,
  filters,
  sort,
  today,
  onApply,
  onClose,
}: FiltersLayerProps) {
  const [draft, setDraft] = useState(filters);
  const [order, setOrder] = useState(sort);
  const [amountText, setAmountText] = useState<AmountText>(() => amountTextOf(filters));
  const [facet, setFacet] = useState<Facet | undefined>(direct);
  const [more, setMore] = useState(
    () => isFilterSet(filters.categorySources) || !isDefaultSort(sort) || direct === 'sort',
  );
  const {showsAccountFilter} = useActiveBankAccounts();
  const amount = readAmountText(amountText);
  const typingSettled = useDebouncedValue(amountText) === amountText;
  const error = amount.error ?? datesError(draft);
  const query = {...draft, amount: amount.error ? draft.amount : amount.amount};
  const labels = useBankTransactionFilterLabels(query, today);
  const count = useQuery({
    ...listTotalsQueryOptions(query),
    enabled: open && !error,
    placeholderData: keepPreviousData,
  });
  const matches = error || count.isPlaceholderData ? undefined : count.data?.count;

  const patch = (change: Partial<Filters>) => setDraft((current) => ({...current, ...change}));
  const reset = () => {
    if (facet === 'sort') setOrder({by: 'date', order: 'DESC'});
    else if (facet === 'amount') setAmountText({exact: false, min: '', max: ''});
    else if (facet) patch(cleared(facet));
    else {
      setDraft({search: draft.search});
      setAmountText({exact: false, min: '', max: ''});
    }
  };
  const summary = (id: Facet) => {
    if (id === 'sort') return sortLabel(order);
    return labels.find((label) => label.key === id)?.label;
  };
  const facetRow = (id: Facet) => {
    const Icon = FACETS[id].icon;
    const value = summary(id);
    return (
      <ChoiceStep
        key={id}
        data-opens={id}
        onClick={() => setFacet(id)}
        icon={<Icon aria-hidden />}
        label={FACETS[id].title}
        value={value}
        empty={FACETS[id].empty}
      />
    );
  };

  const picked = (next: {filters?: Filters; sort?: Sort}) => {
    if (direct) onApply(next.filters ?? query, next.sort ?? order);
    else setFacet(undefined);
  };
  const pane = () => {
    const props = {filters: draft, onChange: patch};
    switch (facet) {
      case 'date':
        return <DatesPane {...props} today={today} />;
      case 'merchantGroup':
        return (
          <MerchantPane
            filters={draft}
            onChange={(change) => {
              patch(change);
              picked({filters: {...query, ...change}});
            }}
          />
        );
      case 'categories':
        return <CategoryPane {...props} />;
      case 'amount':
        return (
          <AmountPane
            text={amountText}
            onTextChange={setAmountText}
            error={amount.waitsForTyping && !typingSettled ? undefined : amount.shown}
          />
        );
      case 'bankAccountIds':
        return <AccountPane {...props} />;
      case 'cashFlows':
        return <TypePane {...props} />;
      case 'tagIds':
        return <TagsPane {...props} />;
      case 'categorySources':
        return <SourcePane {...props} />;
      case 'sort':
        return (
          <SortPane
            sort={order}
            onChange={(next) => {
              setOrder(next);
              picked({sort: next});
            }}
          />
        );
      case undefined:
        return (
          <div className='flex flex-col'>
            {MAIN.filter((id) => id !== 'bankAccountIds' || showsAccountFilter).map(facetRow)}
            {more ? (
              MORE.map(facetRow)
            ) : (
              <Button variant='text' className='self-start' onClick={() => setMore(true)}>
                More filters and sorting
              </Button>
            )}
          </div>
        );
    }
  };

  return (
    <Layer
      open={open}
      title={facet ? FACETS[facet].title : 'Filters'}
      opener={opener}
      onClose={onClose}
      onBack={facet && !direct ? () => setFacet(undefined) : undefined}
      footer={
        <>
          <Button variant='text' onClick={reset}>
            Reset
          </Button>
          <div className='@container flex-[1_1_10rem]'>
            <Button
              className='px-2 text-button-count'
              disabled={Boolean(error)}
              onClick={() => onApply(query, order)}
            >
              {showTransactionsLabel(matches)}
            </Button>
          </div>
        </>
      }
    >
      <StepMovement step={facet ?? 'filters'}>{pane()}</StepMovement>
    </Layer>
  );
}
