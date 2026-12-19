import {
  BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES,
  BANK_TRANSACTION_CATEGORIZATION_SOURCES,
  BANK_TRANSACTION_UNCATEGORIZED,
  MERCHANT_SEARCH_MAX_LENGTH,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';
import {CircleHelp, Landmark, Tag} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {Choice} from '@/components/core/choice';
import {DateRange, type DateRangeValue} from '@/components/core/date-range';
import {TextField} from '@/components/core/field';
import {Mark} from '@/components/core/mark';
import {SearchList} from '@/components/core/search-list';
import {Tabs} from '@/components/core/tabs';
import {FailedAt, describeFailure} from '@/components/shared/load-failure';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {
  BANK_TRANSACTION_CATEGORY_LABELS,
  BANK_TRANSACTION_UNCATEGORIZED_LABEL,
  isBankTransactionCategoryFilterValue,
  isInternalMovementKind,
} from '@/features/banking/types/bank-transaction';
import {toAmountBound} from '@/features/banking/utils/amount-filter';
import {
  BANK_TRANSACTION_CATEGORY_META,
  PICKABLE_CATEGORIES,
} from '@/features/banking/utils/bank-transaction-category-meta';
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
import {useDebouncedValue} from '@/hooks/use-debounced-value';
import {cn} from '@/utils/cn';

import {cashFlowChecked, toggledCashFlows} from '../utils/cash-flows';
import {type AmountText, type Filters, type Sort, datesError} from '../utils/drafts';

type PaneProps = {filters: Filters; onChange: (patch: Partial<Filters>) => void};

const DAY = 'yyyy-MM-dd';
const ALL_TIME = 'all';

const toggled = <T,>(values: readonly T[] | undefined, value: T) =>
  values?.includes(value) ? values.filter((item) => item !== value) : [...(values ?? []), value];
const orNone = <T,>(values: T[]) => (values.length > 0 ? values : undefined);

const dayOf = (date: Date | undefined) => (date ? format(date, DAY) : '');

export function DatesPane({filters, onChange, today}: PaneProps & {today: string}) {
  const now = parseISO(today);
  const presets = [
    {value: ALL_TIME, label: 'All time', from: '', to: ''},
    ...DATE_FILTER_PRESETS.map((preset) => {
      const range = preset.getRange(now);
      return {
        value: preset.label,
        label: preset.label,
        from: dayOf(range.from),
        to: dayOf(range.to),
      };
    }),
  ];
  const range = filters.date;
  const [value, setValue] = useState<DateRangeValue>(() => ({
    preset: range?.from || range?.to ? (findDateFilterPreset(range, now)?.label ?? null) : ALL_TIME,
    from: dayOf(range?.from),
    to: dayOf(range?.to),
  }));
  const change = (next: DateRangeValue) => {
    setValue(next);
    const from = next.from ? parseISO(next.from) : undefined;
    const to = next.to ? parseISO(next.to) : undefined;
    onChange({date: from || to ? {from, to} : undefined});
  };
  return (
    <DateRange
      presets={presets}
      value={value}
      onChange={change}
      error={datesError(filters) ?? undefined}
    />
  );
}

export function MerchantPane({filters, onChange}: PaneProps) {
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query);
  const merchants = useMerchantOptions(search);
  const chosen = useGetMerchant(filters.merchantGroup);
  const listed = merchants.data ?? [];
  const chosenMissing =
    !search.trim() &&
    filters.merchantGroup !== undefined &&
    !listed.some(({id}) => id === filters.merchantGroup);
  const loading = merchants.isPending || (chosenMissing && chosen.isPending);
  const shown = loading
    ? []
    : [...(chosenMissing && chosen.merchant ? [chosen.merchant] : []), ...listed];
  const items = shown.map(({id, name}) => ({value: id, label: name}));
  const empty = () => {
    if (merchants.isError) return "Couldn't load merchants. Try again in a moment.";
    if (loading) return 'Loading merchants…';
    return query.trim() ? 'No matching merchant' : 'No merchants yet';
  };
  return (
    <SearchList
      label='Find merchant'
      items={items}
      empty={empty()}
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

function CategoryChoiceMark({value}: {value: string}) {
  const meta =
    value === BANK_TRANSACTION_UNCATEGORIZED
      ? null
      : BANK_TRANSACTION_CATEGORY_META[value as keyof typeof BANK_TRANSACTION_CATEGORY_META];
  const Icon = meta?.icon ?? CircleHelp;
  return (
    <Mark
      size='choice'
      icon={<Icon />}
      tone={meta ? (meta.color as `var(--color-${string})`) : undefined}
    />
  );
}

export function CategoryPane({filters, onChange}: PaneProps) {
  const items = [...PICKABLE_CATEGORIES]
    .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)))
    .map((value) => ({
      value,
      label: categoryLabel(value),
      mark: <CategoryChoiceMark value={value} />,
    }));
  return (
    <SearchList
      multiple
      label='Find category'
      items={items}
      empty='No matching category'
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
  const currency = useReportingCurrency().data?.currency ?? 'your main currency';
  return (
    <div className='flex flex-col gap-3'>
      <Tabs
        label='Amount'
        value={text.exact ? 'exact' : 'range'}
        onValueChange={(value) =>
          onTextChange({...text, exact: value === 'exact', max: value === 'exact' ? text.min : ''})
        }
        items={[
          {value: 'range', label: 'Range'},
          {value: 'exact', label: 'Exact'},
        ]}
      />
      <div className='grid grid-cols-2 gap-2.25'>
        <TextField
          label={text.exact ? 'Amount' : 'At least'}
          inputMode='decimal'
          placeholder='Any'
          value={text.min}
          error={text.exact || toAmountBound(text.min) === null ? error : undefined}
          onChange={(event) => onTextChange({...text, min: event.target.value})}
        />
        {!text.exact && (
          <TextField
            label='At most'
            inputMode='decimal'
            placeholder='Any'
            value={text.max}
            error={toAmountBound(text.min) === null ? undefined : error}
            onChange={(event) => onTextChange({...text, max: event.target.value})}
          />
        )}
      </div>
      <p className='font-text text-detail text-ink-quiet'>
        In {currency}, for money in or out. Both limits are included.
      </p>
    </div>
  );
}

const SEARCHED_ACCOUNTS = 8;

function PaneFailed({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry: () => Promise<unknown>;
}) {
  const failure = describeFailure(error);
  return (
    <div role='alert' className='flex flex-col items-start gap-1 py-3 font-text'>
      <h3 className='text-choice text-ink'>{title}</h3>
      <p className='text-detail text-ink-quiet'>{failure.description}</p>
      <p className='text-detail text-ink-quiet tabular-nums'>
        {failure.code && `${failure.code} · `}
        <FailedAt />
      </p>
      <Button variant='text' onClick={() => void onRetry()}>
        Try again
      </Button>
    </div>
  );
}

export function AccountPane({filters, onChange}: PaneProps) {
  const {accounts, needsAccountName, isPending, isError, error, refetch} = useActiveBankAccounts();
  if (isError)
    return <PaneFailed title="Couldn't load bank accounts" error={error} onRetry={refetch} />;
  if (isPending)
    return <p className='py-3 font-text text-detail text-ink-quiet'>Loading accounts…</p>;
  const label = (account: (typeof accounts)[number]) =>
    needsAccountName(account.id) ? account.label : `${account.bankName} · ${account.name}`;
  if (accounts.length > SEARCHED_ACCOUNTS)
    return (
      <SearchList
        multiple
        label='Find account'
        items={accounts.map((account) => ({
          value: account.id,
          label: label(account),
          mark: <Mark size='choice' icon={<Landmark />} />,
        }))}
        empty='No matching account'
        value={filters.bankAccountIds ?? []}
        onValueChange={(bankAccountIds) => onChange({bankAccountIds: orNone(bankAccountIds)})}
      />
    );
  return (
    <div className='flex flex-col'>
      {accounts.map((account) => (
        <Choice
          key={account.id}
          many
          checked={filters.bankAccountIds?.includes(account.id) ?? false}
          mark={<Mark size='choice' icon={<Landmark />} />}
          onClick={() =>
            onChange({bankAccountIds: orNone(toggled(filters.bankAccountIds, account.id))})
          }
        >
          {label(account)}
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
            className={cn(isInternalMovementKind(value) && 'pl-8')}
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
  const {tags} = useGetTags();
  return (
    <SearchList
      multiple
      label='Find tag'
      items={(tags ?? []).map((tag) => ({
        value: tag.id,
        label: tag.name,
        mark: <Mark size='choice' icon={<Tag />} />,
      }))}
      empty={tags?.length === 0 ? 'No tags yet' : 'No matching tag'}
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
