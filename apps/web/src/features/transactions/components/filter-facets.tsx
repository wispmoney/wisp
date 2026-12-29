import {
  BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES,
  BANK_TRANSACTION_CATEGORIZATION_SOURCES,
  BANK_TRANSACTION_UNCATEGORIZED,
  MERCHANT_SEARCH_MAX_LENGTH,
} from '@wisp/contracts';
import {useState} from 'react';

import {Choice, ChoiceBones} from '@/components/core/choice';
import {DateRange, type DateRangeValue} from '@/components/core/date-range';
import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {AmountField} from '@/components/core/field';
import {FieldPair} from '@/components/core/field-pair';
import {SearchList} from '@/components/core/search-list';
import {TabPanel, Tabs} from '@/components/core/tabs';
import {useAccountArtwork} from '@/features/banking/api/use-account-artwork';
import {
  type ActiveBankAccount,
  useActiveBankAccounts,
} from '@/features/banking/api/use-active-bank-accounts';
import {useTagOptions} from '@/features/banking/api/use-tag-options';
import {AccountMark} from '@/features/banking/components/account-mark';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {
  BANK_TRANSACTION_CATEGORY_LABELS,
  BANK_TRANSACTION_UNCATEGORIZED_LABEL,
  isBankTransactionCategoryFilterValue,
  isInternalMovementKind,
} from '@/features/banking/types/bank-transaction';
import {toAmountBound} from '@/features/banking/utils/amount-filter';
import {PICKABLE_CATEGORIES} from '@/features/banking/utils/bank-transaction-category-meta';
import {SORTS, SORT_IDS, sortIdOf} from '@/features/banking/utils/bank-transaction-sort';
import {
  DATE_FILTER_PRESETS,
  findDateFilterPreset,
} from '@/features/banking/utils/date-filter-presets';
import {CASH_FLOW_LABELS} from '@/features/banking/utils/drill-filters';
import {formatBankTransactionCategorySource} from '@/features/banking/utils/formatters';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useMerchantOptions} from '@/features/merchants/api/use-merchant-options';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useAnsweredText} from '@/hooks/use-answered-text';
import {useDebouncedValue} from '@/hooks/use-debounced-value';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {withoutIbans} from '@/utils/account-numbers';
import {HttpError} from '@/utils/api';
import {cn} from '@/utils/cn';
import {currencySign} from '@/utils/format-currency';

import {cashFlowChecked, toggledCashFlows} from '../utils/cash-flows';
import {
  AMOUNT_ERRORS,
  type AmountText,
  DATES_ERRORS,
  type Filters,
  type Sort,
  datesError,
} from '../utils/drafts';
import {CategoryChoiceMark} from './details/category-step';

type PaneProps = {filters: Filters; onChange: (patch: Partial<Filters>) => void};

const ALL_TIME = 'all';

const toggled = <T,>(values: readonly T[] | undefined, value: T) =>
  values?.includes(value) ? values.filter((item) => item !== value) : [...(values ?? []), value];
const orNone = <T,>(values: T[]) => (values.length > 0 ? values : undefined);

export function DatesPane({filters, onChange, today}: PaneProps & {today: string}) {
  const calendar = {today, startDay: useMonthStartDay()};
  const presets = [
    {value: ALL_TIME, label: 'All time', from: '', to: ''},
    ...DATE_FILTER_PRESETS.map(({label, getRange, getDates}) => ({
      value: label,
      label,
      note: getDates?.(calendar),
      ...getRange(calendar),
    })),
  ];
  const range = filters.date;
  const error = datesError(filters);
  const [value, setValue] = useState<DateRangeValue>(() => ({
    preset:
      range?.from || range?.to ? (findDateFilterPreset(range, calendar)?.label ?? null) : ALL_TIME,
    from: range?.from ?? '',
    to: range?.to ?? '',
  }));
  const change = (next: DateRangeValue) => {
    setValue(next);
    const from = next.from || undefined;
    const to = next.to || undefined;
    onChange({date: from || to ? {from, to} : undefined});
  };
  return (
    <DateRange
      presets={presets}
      value={value}
      onChange={change}
      failure={{text: error?.text, room: DATES_ERRORS}}
      wrong={error?.field}
    />
  );
}

export function MerchantPane({filters, onChange}: PaneProps) {
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query);
  const merchants = useMerchantOptions(search);
  const searched = useAnsweredText(search, merchants);
  const chosen = useGetMerchant(filters.merchantGroup);
  const listed = merchants.data ?? [];
  const chosenMissing =
    !search.trim() &&
    filters.merchantGroup !== undefined &&
    !listed.some(({id}) => id === filters.merchantGroup);
  const [goneId, setGoneId] = useState<string>();
  const chosenIsGone = goneId !== undefined && goneId === filters.merchantGroup;
  if (!chosenIsGone && chosen.error instanceof HttpError && chosen.error.status === 404)
    setGoneId(filters.merchantGroup);
  const waitsForChosen = !merchants.isPending && chosenMissing && !chosen.merchant && !chosenIsGone;
  const loading = merchants.isPending || waitsForChosen;
  const shown = loading
    ? []
    : [...(chosenMissing && chosen.merchant ? [chosen.merchant] : []), ...listed];
  const items = shown.map((merchant) => ({
    value: merchant.id,
    label: withoutIbans(merchant.name),
    mark: <MerchantMark merchant={merchant} size='choice' />,
  }));
  const failure = useHeldFailure(waitsForChosen ? {...chosen, data: chosen.merchant} : merchants, {
    scope: search,
    section: {missing: false, reads: waitsForChosen ? [merchants] : []},
  });
  return (
    <SearchList
      label='Find merchant'
      items={failure ? [] : items}
      what='merchant'
      empty='No merchants yet'
      answer={{
        pending: loading,
        loading: 'Loading merchants…',
        failed: "Couldn't load merchants",
        failure,
        searched,
      }}
      value={filters.merchantGroup ?? null}
      onValueChange={(merchantGroup) => onChange({merchantGroup})}
      onQueryChange={(next) => setQuery(next.slice(0, MERCHANT_SEARCH_MAX_LENGTH))}
    />
  );
}

const categoryLabel = (value: string) =>
  value === BANK_TRANSACTION_UNCATEGORIZED
    ? BANK_TRANSACTION_UNCATEGORIZED_LABEL
    : BANK_TRANSACTION_CATEGORY_LABELS[value as keyof typeof BANK_TRANSACTION_CATEGORY_LABELS];

export function CategoryPane({filters, onChange}: PaneProps) {
  const items = [...PICKABLE_CATEGORIES]
    .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)))
    .map((value) => ({
      value,
      label: categoryLabel(value),
      mark: <CategoryChoiceMark category={value} />,
    }));
  return (
    <SearchList
      multiple
      label='Find category'
      items={items}
      what='category'
      value={filters.categories ?? []}
      onValueChange={(values) =>
        onChange({categories: orNone(values.filter(isBankTransactionCategoryFilterValue))})
      }
    />
  );
}

export function AmountPane({
  text,
  onTextChange,
  error,
}: {
  text: AmountText;
  onTextChange: (text: AmountText) => void;
  error?: string;
}) {
  const currency = useReportingCurrency().data?.currency;
  const sign = currency ? currencySign(currency) : '';
  const minIsWrong = text.exact || toAmountBound(text.min) === null;
  const mode = text.exact ? 'exact' : 'range';
  return (
    <Tabs
      label='Amount'
      value={mode}
      onValueChange={(value) =>
        onTextChange({
          ...text,
          exact: value === 'exact',
          max: value === 'exact' ? text.min : '',
        })
      }
      items={[
        {value: 'range', label: 'Range'},
        {value: 'exact', label: 'Exact'},
      ]}
    >
      <TabPanel value={mode} tabIndex={-1}>
        <div className='pt-3'>
          <FieldPair holds='amounts' failure={{text: error, room: AMOUNT_ERRORS}}>
            {(wrongField) => (
              <>
                <AmountField
                  label={text.exact ? 'Amount' : 'At least'}
                  currency={sign}
                  placeholder='Any'
                  value={text.min}
                  {...(minIsWrong && wrongField)}
                  onChange={(event) => onTextChange({...text, min: event.target.value})}
                />
                <div className={cn(text.exact && 'invisible')}>
                  <AmountField
                    label='At most'
                    currency={sign}
                    placeholder='Any'
                    value={text.max}
                    {...(!minIsWrong && wrongField)}
                    onChange={(event) => onTextChange({...text, max: event.target.value})}
                  />
                </div>
              </>
            )}
          </FieldPair>
        </div>
      </TabPanel>
    </Tabs>
  );
}

const SEARCHED_ACCOUNTS = 8;
const BONES = 3;

export function AccountPane({filters, onChange}: PaneProps) {
  const {accounts, isPending, failure} = useActiveBankAccounts();
  const artwork = useAccountArtwork(accounts.map(({id}) => id));
  const markOf = ({id, bankName}: ActiveBankAccount) => (
    <AccountMark account={{bankName, artwork: artwork(id)}} />
  );
  const [fills] = useState(isPending || failure !== undefined);
  if (failure)
    return (
      <div data-fills className='py-3'>
        <FailedLoad title="Couldn't load bank accounts" titleAs='h3' failure={failure} />
      </div>
    );
  if (isPending)
    return (
      <div data-fills>
        <ChoiceBones marked label='Loading accounts…' count={BONES} />
      </div>
    );
  if (accounts.length === 0)
    return (
      <div data-fills={fills || undefined}>
        <EmptyText title='No accounts to choose' />
      </div>
    );
  if (accounts.length > SEARCHED_ACCOUNTS)
    return (
      <div data-fills={fills || undefined}>
        <SearchList
          multiple
          label='Find account'
          items={accounts.map((account) => ({
            value: account.id,
            label: account.name,
            keywords: [account.realName, account.bankName].filter(Boolean).join(' '),
            mark: markOf(account),
          }))}
          what='account'
          value={filters.bankAccountIds ?? []}
          onValueChange={(bankAccountIds) => onChange({bankAccountIds: orNone(bankAccountIds)})}
        />
      </div>
    );
  return (
    <div data-fills={fills || undefined} className='flex flex-col'>
      {accounts.map((account) => (
        <Choice
          key={account.id}
          many
          checked={filters.bankAccountIds?.includes(account.id) ?? false}
          mark={markOf(account)}
          onClick={() =>
            onChange({bankAccountIds: orNone(toggled(filters.bankAccountIds, account.id))})
          }
        >
          {account.name}
        </Choice>
      ))}
    </div>
  );
}

export function TypePane({filters, onChange}: PaneProps) {
  const selected = filters.cashFlows ?? [];
  return (
    <div className='flex flex-col'>
      {BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES.map((value) => {
        const state = cashFlowChecked(selected, value);
        return (
          <Choice
            key={value}
            many
            checked={state === true}
            aria-pressed={state}
            isPartOfAbove={isInternalMovementKind(value)}
            onClick={() => onChange({cashFlows: orNone(toggledCashFlows(selected, value))})}
          >
            {CASH_FLOW_LABELS[value]}
          </Choice>
        );
      })}
    </div>
  );
}

export function TagsPane({filters, onChange}: PaneProps) {
  const {options, answer} = useTagOptions();
  return (
    <SearchList
      multiple
      label='Find tag'
      items={options}
      what='tag'
      empty='No tags yet'
      answer={answer}
      value={filters.tagIds ?? []}
      onValueChange={(tagIds) => onChange({tagIds: orNone(tagIds)})}
    />
  );
}

export function SourcePane({filters, onChange}: PaneProps) {
  return (
    <div className='flex flex-col'>
      {BANK_TRANSACTION_CATEGORIZATION_SOURCES.map((source) => (
        <Choice
          key={source}
          many
          checked={filters.categorySources?.includes(source) ?? false}
          onClick={() =>
            onChange({categorySources: orNone(toggled(filters.categorySources, source))})
          }
        >
          {formatBankTransactionCategorySource(source) ?? source}
        </Choice>
      ))}
    </div>
  );
}

export function SortPane({sort, onChange}: {sort: Sort; onChange: (sort: Sort) => void}) {
  const current = sortIdOf(sort);
  return (
    <div className='flex flex-col'>
      {SORT_IDS.map((id) => (
        <Choice key={id} checked={id === current} onClick={() => onChange(SORTS[id].sort)}>
          {SORTS[id].label}
        </Choice>
      ))}
    </div>
  );
}
