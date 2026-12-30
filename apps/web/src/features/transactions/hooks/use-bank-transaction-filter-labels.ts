import {BANK_TRANSACTION_UNCATEGORIZED} from '@wisp/contracts';

import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {useSeriesDirection} from '@/features/banking/api/use-series-direction';
import {
  BANK_TRANSACTION_CATEGORY_LABELS,
  BANK_TRANSACTION_FILTER_KEYS,
  BANK_TRANSACTION_UNCATEGORIZED_LABEL,
  type BankTransactionFilterParams,
} from '@/features/banking/types/bank-transaction';
import {amountFilterLabel} from '@/features/banking/utils/amount-filter';
import {findDateFilterPreset} from '@/features/banking/utils/date-filter-presets';
import {
  CASH_FLOW_LABELS,
  CATEGORY_STATUS_LABELS,
  isFilterSet,
} from '@/features/banking/utils/drill-filters';
import {formatBankTransactionCategorySource} from '@/features/banking/utils/formatters';
import {recurringName} from '@/features/banking/utils/recurring-format';
import type {Calendar} from '@/features/banking/utils/shown-period';
import {useMerchantName} from '@/features/merchants/api/use-merchant-name';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {withoutIbans} from '@/utils/account-numbers';
import {datedDayLabel, hasFourDigitYear} from '@/utils/day-labels';

export type BankTransactionFilterKey = (typeof BANK_TRANSACTION_FILTER_KEYS)[number];

export type FilterLabel = {
  key: BankTransactionFilterKey;
  label: string;
  full: string;
  name?: string;
  isWaiting?: boolean;
};

const one = (key: BankTransactionFilterKey, label: string): FilterLabel => ({
  key,
  label,
  full: label,
});

function several(
  key: BankTransactionFilterKey,
  names: string[],
  count: number,
  [singular, plural]: [string, string],
): FilterLabel {
  const [first, ...rest] = names;
  if (!first || names.length < count)
    return one(key, count === 1 ? `One ${singular}` : `${count} ${plural}`);
  return {
    key,
    label: rest.length > 0 ? `${first} +${rest.length}` : first,
    full: names.join(', '),
  };
}

function dateLabel(range: NonNullable<BankTransactionFilterParams['date']>, calendar: Calendar) {
  const preset = findDateFilterPreset(range, calendar);
  if (preset) return preset.label;
  const day = (date: string) => (hasFourDigitYear(date) ? datedDayLabel(date) : date);
  if (!range.from) return range.to ? `Until ${day(range.to)}` : 'Any date';
  if (!range.to) return `From ${day(range.from)}`;
  return range.from === range.to ? day(range.from) : `${day(range.from)} – ${day(range.to)}`;
}

export function useBankTransactionFilterLabels(
  filters: BankTransactionFilterParams,
  today: string,
  listed?: Parameters<typeof useSeriesDirection>[2],
) {
  const startDay = useMonthStartDay();
  const {accounts} = useActiveBankAccounts();
  const reportingCurrency = useReportingCurrency().data?.currency;
  const currency = reportingCurrency ?? 'main currency';
  const {tags} = useGetTags();
  const merchantName = useMerchantName(filters.merchantGroup);
  const series = useSeriesDirection(filters.recurringSeriesKey, today, listed);
  const chips: FilterLabel[] = [];
  if (filters.uncategorized) chips.push(one('uncategorized', 'Uncategorized'));
  if (filters.waiting) chips.push(one('waiting', 'Waiting'));
  if (filters.date?.from || filters.date?.to)
    chips.push(one('date', dateLabel(filters.date, {today, startDay})));
  if (filters.amount && isFilterSet(filters.amount))
    chips.push(one('amount', amountFilterLabel(filters.amount, reportingCurrency)));
  if (filters.categories?.length)
    chips.push(
      several(
        'categories',
        filters.categories.map((value) =>
          value === BANK_TRANSACTION_UNCATEGORIZED
            ? BANK_TRANSACTION_UNCATEGORIZED_LABEL
            : BANK_TRANSACTION_CATEGORY_LABELS[value],
        ),
        filters.categories.length,
        ['category', 'categories'],
      ),
    );
  if (filters.cashFlows?.length)
    chips.push(
      several(
        'cashFlows',
        filters.cashFlows.map((value) => CASH_FLOW_LABELS[value]),
        filters.cashFlows.length,
        ['kind', 'kinds'],
      ),
    );
  if (filters.bankAccountIds?.length)
    chips.push(
      several(
        'bankAccountIds',
        accounts
          .filter((account) => filters.bankAccountIds!.includes(account.id))
          .map(({name}) => name),
        filters.bankAccountIds.length,
        ['bank account', 'bank accounts'],
      ),
    );
  if (filters.categorySources?.length)
    chips.push(
      several(
        'categorySources',
        filters.categorySources.map((value) => formatBankTransactionCategorySource(value) ?? value),
        filters.categorySources.length,
        ['source', 'sources'],
      ),
    );
  if (filters.baseAmount)
    chips.push(
      one(
        'baseAmount',
        filters.baseAmount === 'MISSING'
          ? `Not in ${currency} totals`
          : `Included in ${currency} totals`,
      ),
    );
  if (filters.categoryStatuses?.length)
    chips.push(
      one(
        'categoryStatuses',
        filters.categoryStatuses.map((value) => CATEGORY_STATUS_LABELS[value]).join(' or '),
      ),
    );
  if (filters.recurringSeriesKey) {
    const name = series.direction && recurringName(series.direction).toLowerCase();
    chips.push({
      ...one('recurringSeriesKey', name ? `One ${name}` : 'Recurring'),
      name,
      isWaiting: series.isWaiting,
    });
  }
  if (filters.merchantGroup) chips.push(one('merchantGroup', merchantName ?? 'One merchant'));
  if (filters.incomeSource)
    chips.push(one('incomeSource', withoutIbans(filters.incomeSource.replace(/^INCOME:/, ''))));
  if (filters.tagIds?.length)
    chips.push(
      several(
        'tagIds',
        (tags ?? []).filter((tag) => filters.tagIds!.includes(tag.id)).map((tag) => tag.name),
        filters.tagIds.length,
        ['tag', 'tags'],
      ),
    );

  return chips;
}
