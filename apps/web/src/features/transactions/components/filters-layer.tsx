import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {ChoiceStep} from '@/components/core/choice';
import {Layer} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {listTotalsQueryOptions} from '@/features/banking/api/use-bank-transaction-ledger';
import {BANK_TRANSACTION_FILTER_KEYS} from '@/features/banking/types/bank-transaction';
import {isFilterSet} from '@/features/banking/utils/drill-filters';
import {showTransactionsLabel} from '@/features/banking/utils/transaction-filter-list';
import {useMerchantOptions} from '@/features/merchants/api/use-merchant-options';
import {useDebouncedValue} from '@/hooks/use-debounced-value';

import {useBankTransactionFilterLabels} from '../hooks/use-bank-transaction-filter-labels';
import {
  type AmountText,
  type Filters,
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
  SourcePane,
  TagsPane,
  TypePane,
} from './filter-facets';

const ROWS: Facet[] = [
  'date',
  'merchantGroup',
  'categories',
  'amount',
  'bankAccountIds',
  'cashFlows',
  'tagIds',
  'categorySources',
];

type FiltersLayerProps = {
  open: boolean;
  direct?: Facet;
  opener: HTMLElement | null;
  returnTo: () => HTMLElement | null;
  filters: Filters;
  today: string;
  onApply: (filters: Filters) => void;
  onClose: () => void;
};

export function FiltersLayer({
  open,
  direct,
  opener,
  returnTo,
  filters,
  today,
  onApply,
  onClose,
}: FiltersLayerProps) {
  const [draft, setDraft] = useState(filters);
  const [amountText, setAmountText] = useState<AmountText>(() => amountTextOf(filters));
  const [facet, setFacet] = useState<Facet | undefined>(direct);
  const [resets, setResets] = useState(0);
  useMerchantOptions('', open);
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
  const canReset = () => {
    const hasAmount = amountText.exact || amountText.min !== '' || amountText.max !== '';
    if (facet) return facet === 'amount' ? hasAmount : isFilterSet(draft[facet]);
    return (
      hasAmount ||
      BANK_TRANSACTION_FILTER_KEYS.some((key) => key !== 'search' && isFilterSet(draft[key]))
    );
  };
  const reset = () => {
    setResets(resets + 1);
    if (facet === 'amount') setAmountText({exact: false, min: '', max: ''});
    else if (facet) patch({[facet]: undefined});
    else {
      setDraft({search: draft.search});
      setAmountText({exact: false, min: '', max: ''});
    }
  };
  const facetRow = (id: Facet) => {
    const Icon = FACETS[id].icon;
    return (
      <ChoiceStep
        key={id}
        data-opens={id}
        onClick={() => setFacet(id)}
        icon={<Icon aria-hidden />}
        label={FACETS[id].title}
        value={labels.find((label) => label.key === id)?.label}
        empty={FACETS[id].empty}
      />
    );
  };

  const picked = (next: Filters) => {
    if (direct) onApply(next);
    else setFacet(undefined);
  };
  const pane = () => {
    const props = {filters: draft, onChange: patch};
    switch (facet) {
      case 'date':
        return <DatesPane key={resets} {...props} today={today} />;
      case 'merchantGroup':
        return (
          <MerchantPane
            filters={draft}
            onChange={(change) => {
              patch(change);
              picked({...query, ...change});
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
      case undefined:
        return (
          <div className='flex flex-col'>
            {ROWS.filter((id) => id !== 'bankAccountIds' || showsAccountFilter).map(facetRow)}
          </div>
        );
    }
  };

  return (
    <Layer
      open={open}
      title={facet ? FACETS[facet].title : 'Filters'}
      opener={opener}
      returnTo={returnTo}
      onClose={onClose}
      onBack={facet && !direct ? () => setFacet(undefined) : undefined}
      footer={
        <>
          <Button variant='text' locked={!canReset()} onClick={reset}>
            Reset
          </Button>
          <div className='@container flex-[1_1_10rem]'>
            <Button
              className='px-2 text-button-count'
              disabled={Boolean(error)}
              onClick={() => onApply(query)}
            >
              {showTransactionsLabel(matches)}
            </Button>
          </div>
        </>
      }
    >
      <StepMovement step={facet ?? 'filters'} place={facet ? 1 : 0}>
        {pane()}
      </StepMovement>
    </Layer>
  );
}
