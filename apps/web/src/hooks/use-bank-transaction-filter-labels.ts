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
import {DATE_FILTER_PRESETS} from '@/features/banking/utils/date-filter-presets';
import {CASH_FLOW_LABELS, CATEGORY_STATUS_LABELS} from '@/features/banking/utils/drill-filters';
import {formatBankTransactionCategorySource} from '@/features/banking/utils/formatters';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';

export type BankTransactionFilterKey = (typeof BANK_TRANSACTION_FILTER_KEYS)[number];

export type FilterLabel = {key: BankTransactionFilterKey; label: string};

const list = (labels: string[], noun: string) =>
  labels.length <= 2 ? labels.join(', ') : `${labels.length} ${noun}`;

function tagsLabel(names: string[], count: number) {
  if (names.length === count) return list(names, 'tags');
  if (count === 1) return 'One tag';
  return `${count} tags`;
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
  const currency = useReportingCurrency().data?.currency ?? 'main currency';
  const {tags} = useGetTags();
  const chips: FilterLabel[] = [];
  if (filters.needsAttention) chips.push({key: 'needsAttention', label: 'To check'});
  if (filters.waiting) chips.push({key: 'waiting', label: 'Waiting'});
  if (filters.date?.from || filters.date?.to)
    chips.push({key: 'date', label: dateLabel(filters.date, parseISO(today))});
  if (filters.categories?.length)
    chips.push({
      key: 'categories',
      label: list(
        filters.categories.map((value) =>
          value === BANK_TRANSACTION_UNCATEGORIZED
            ? BANK_TRANSACTION_UNCATEGORIZED_LABEL
            : BANK_TRANSACTION_CATEGORY_LABELS[value],
        ),
        'categories',
      ),
    });
  if (filters.cashFlows?.length)
    chips.push({
      key: 'cashFlows',
      label: list(
        filters.cashFlows.map((value) => CASH_FLOW_LABELS[value]),
        'kinds',
      ),
    });
  if (filters.bankAccountIds?.length)
    chips.push({
      key: 'bankAccountIds',
      label: list(
        accounts
          .filter((account) => filters.bankAccountIds!.includes(account.id))
          .map((account) => (needsAccountName(account.id) ? account.label : account.bankName)),
        'accounts',
      ),
    });
  if (filters.categorySources?.length)
    chips.push({
      key: 'categorySources',
      label: list(
        filters.categorySources.map((value) => formatBankTransactionCategorySource(value) ?? value),
        'sources',
      ),
    });
  if (filters.baseAmount)
    chips.push({
      key: 'baseAmount',
      // Only links from a total set it: to list the rows the total leaves out, or exactly the ones it adds up.
      label:
        filters.baseAmount === 'MISSING'
          ? `Missing ${currency} amount`
          : `Included in ${currency} totals`,
    });
  if (filters.categoryStatuses?.length)
    chips.push({
      key: 'categoryStatuses',
      label: filters.categoryStatuses.map((value) => CATEGORY_STATUS_LABELS[value]).join(' or '),
    });
  if (filters.recurringSeriesKey)
    chips.push({key: 'recurringSeriesKey', label: 'One recurring payment'});
  if (filters.merchantGroup) chips.push({key: 'merchantGroup', label: 'One merchant'});
  if (filters.incomeSource) chips.push({key: 'incomeSource', label: 'One income source'});
  if (filters.tagIds?.length) {
    // A link can name a tag deleted since; it still filters, so the chip says how many tags it holds.
    const names = (tags ?? [])
      .filter((tag) => filters.tagIds!.includes(tag.id))
      .map((tag) => tag.name);
    chips.push({key: 'tagIds', label: tagsLabel(names, filters.tagIds.length)});
  }

  return chips;
}
