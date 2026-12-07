import {BANK_TRANSACTION_UNCATEGORIZED} from '@wisp/contracts';
import {format, isSameDay, parseISO} from 'date-fns';

import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {
  BANK_TRANSACTION_CATEGORY_LABELS,
  BANK_TRANSACTION_FILTER_KEYS,
  BANK_TRANSACTION_UNCATEGORIZED_LABEL,
  type BankTransactionFilterParams,
} from '@/features/banking/types/bank-transaction';
import {amountFilterLabel} from '@/features/banking/utils/amount-filter';
import {DATE_FILTER_PRESETS} from '@/features/banking/utils/date-filter-presets';
import {
  CASH_FLOW_LABELS,
  CATEGORY_STATUS_LABELS,
  isFilterSet,
} from '@/features/banking/utils/drill-filters';
import {formatBankTransactionCategorySource} from '@/features/banking/utils/formatters';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';

export type BankTransactionFilterKey = (typeof BANK_TRANSACTION_FILTER_KEYS)[number];

/** A filter in force: `label` is short enough for a chip ("Groceries +2"), `full` names every value. */
export type FilterLabel = {key: BankTransactionFilterKey; label: string; full: string};

const one = (key: BankTransactionFilterKey, label: string): FilterLabel => ({
  key,
  label,
  full: label,
});

/** The first value and how many more. A value that can't be named (deleted since the link was made) leaves a count. */
function several(
  key: BankTransactionFilterKey,
  names: string[],
  count: number,
  [singular, plural]: [string, string],
): FilterLabel {
  if (names.length < count) return one(key, count === 1 ? `One ${singular}` : `${count} ${plural}`);
  const [first, ...rest] = names;
  return {
    key,
    label: rest.length > 0 ? `${first} +${rest.length}` : first,
    full: names.join(', '),
  };
}

export function dateLabel(range: NonNullable<BankTransactionFilterParams['date']>, today: Date) {
  const preset = DATE_FILTER_PRESETS.find(({getRange}) => {
    const r = getRange(today);
    return range.from && isSameDay(r.from, range.from) && range.to && isSameDay(r.to, range.to);
  });
  if (preset) return preset.label;
  const day = (date: Date) => format(date, 'd MMM yyyy');
  if (!range.from) return range.to ? `Until ${day(range.to)}` : 'Any date';
  if (!range.to) return `From ${day(range.from)}`;
  return isSameDay(range.from, range.to)
    ? day(range.from)
    : `${day(range.from)} – ${day(range.to)}`;
}

/** `today` is the page's `useLocalDate()` day, so preset names follow it past midnight. */
export function useBankTransactionFilterLabels(
  filters: BankTransactionFilterParams,
  today: string,
) {
  const {accounts, needsAccountName} = useActiveBankAccounts();
  const reportingCurrency = useReportingCurrency().data?.currency;
  const currency = reportingCurrency ?? 'main currency';
  const {tags} = useGetTags();
  const {merchant} = useGetMerchant(filters.merchantGroup);
  const chips: FilterLabel[] = [];
  if (filters.needsAttention) chips.push(one('needsAttention', 'To check'));
  if (filters.waiting) chips.push(one('waiting', 'Waiting'));
  if (filters.date?.from || filters.date?.to)
    chips.push(one('date', dateLabel(filters.date, parseISO(today))));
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
          .map((account) => (needsAccountName(account.id) ? account.label : account.bankName)),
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
        // Only links from a total set it: to list the rows the total leaves out, or exactly the ones it adds up.
        filters.baseAmount === 'MISSING'
          ? `Missing ${currency} amount`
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
  if (filters.recurringSeriesKey) chips.push(one('recurringSeriesKey', 'One recurring payment'));
  if (filters.merchantGroup) chips.push(one('merchantGroup', merchant?.name ?? 'One merchant'));
  if (filters.incomeSource) chips.push(one('incomeSource', 'One income source'));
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
