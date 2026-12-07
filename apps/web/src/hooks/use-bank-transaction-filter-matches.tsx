import {useNavigate} from '@tanstack/react-router';
import {
  BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES,
  BANK_TRANSACTION_CATEGORIES,
  BANK_TRANSACTION_CATEGORIZATION_SOURCES,
  BANK_TRANSACTION_UNCATEGORIZED,
} from '@wisp/contracts';
import {isSameDay, parseISO} from 'date-fns';

import type {FilterMenuMatch} from '@/components/shared/filter-menu';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {BankTransactionCategoryIcon} from '@/features/banking/components/bank-transaction-category-icon';
import {TagDot} from '@/features/banking/components/tag-pill';
import {
  BANK_TRANSACTION_CATEGORY_LABELS,
  BANK_TRANSACTION_UNCATEGORIZED_LABEL,
  type BankTransactionFilterParams,
} from '@/features/banking/types/bank-transaction';
import {AMOUNT_FILTER_PRESETS, formatAmountBound} from '@/features/banking/utils/amount-filter';
import {DATE_FILTER_PRESETS} from '@/features/banking/utils/date-filter-presets';
import {CASH_FLOW_LABELS} from '@/features/banking/utils/drill-filters';
import {formatBankTransactionCategorySource} from '@/features/banking/utils/formatters';
import {
  STATUS_FILTER_OPTIONS,
  TRANSACTION_FILTERS,
  type TransactionFilterId,
} from '@/features/banking/utils/transaction-filter-list';
import {useMerchantOptions} from '@/features/merchants/api/use-merchant-options';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';

import {useAmountFilter} from './use-amount-filter';
import {useBankTransactionArrayFilter} from './use-bank-transaction-array-filter';
import {useCashFlowFilter} from './use-cash-flow-filter';
import {useDebouncedValue} from './use-debounced-value';
import {useMerchantFilter} from './use-merchant-filter';
import {useStatusFilter} from './use-status-filter';

const MATCHES_SHOWN = 24;

type Candidate = Omit<FilterMenuMatch, 'filter' | 'lead'> & {
  filter: TransactionFilterId;
  /** More words a value is found by, such as an account's bank. */
  words?: string;
  lead?: FilterMenuMatch['lead'];
};

/**
 * The filter values that match what is typed in the menu's search box: a value by any part of its name, and every
 * value of a filter whose own name starts with it ("tag" lists the tags). Merchants are matched by the server, the
 * rest here. Those whose name starts with it come first. `isSearching` while the server has not answered for it.
 */
export function useBankTransactionFilterMatches(
  filters: BankTransactionFilterParams,
  query: string,
  today: string,
): {matches: FilterMenuMatch[]; isSearching: boolean} {
  const needle = query.trim().toLowerCase();
  const navigate = useNavigate({from: '/transactions/'});
  const categories = useBankTransactionArrayFilter(filters, 'categories');
  const tagFilter = useBankTransactionArrayFilter(filters, 'tagIds');
  const accountFilter = useBankTransactionArrayFilter(filters, 'bankAccountIds');
  const sources = useBankTransactionArrayFilter(filters, 'categorySources');
  const cashFlows = useCashFlowFilter(filters);
  const status = useStatusFilter(filters);
  const merchant = useMerchantFilter(filters);
  const amount = useAmountFilter(filters);
  const currency = useReportingCurrency().data?.currency;
  const {accounts, showsAccountFilter} = useActiveBankAccounts();
  const {tags} = useGetTags();
  const merchantQuery = useDebouncedValue(needle);
  const merchants = useMerchantOptions(merchantQuery, merchantQuery.length > 0);
  if (!needle) return {matches: [], isSearching: false};

  const day = parseISO(today);
  const isDateRange = ({from, to}: {from: Date; to: Date}) =>
    filters.date?.from !== undefined &&
    filters.date.to !== undefined &&
    isSameDay(filters.date.from, from) &&
    isSameDay(filters.date.to, to);
  const local: Candidate[] = [
    ...DATE_FILTER_PRESETS.map((preset): Candidate => {
      const range = preset.getRange(day);
      const isOn = isDateRange(range);
      return {
        id: `date-${preset.label}`,
        filter: 'date',
        label: preset.label,
        isOn,
        onPick: () =>
          void navigate({search: (prev) => ({...prev, date: isOn ? undefined : range})}),
      };
    }),
    ...AMOUNT_FILTER_PRESETS.map((preset): Candidate => {
      const isOn = amount.preset?.id === preset.id;
      return {
        id: `amount-${preset.id}`,
        filter: 'amount',
        label: preset.label((value) => formatAmountBound(value, currency)),
        isOn,
        onPick: () => amount.apply(isOn ? {} : preset.range),
      };
    }),
    ...[BANK_TRANSACTION_UNCATEGORIZED, ...BANK_TRANSACTION_CATEGORIES].map(
      (category): Candidate => ({
        id: `categories-${category}`,
        filter: 'categories',
        label:
          category === BANK_TRANSACTION_UNCATEGORIZED
            ? BANK_TRANSACTION_UNCATEGORIZED_LABEL
            : BANK_TRANSACTION_CATEGORY_LABELS[category],
        lead: (
          <BankTransactionCategoryIcon
            category={category === BANK_TRANSACTION_UNCATEGORIZED ? null : category}
            className='size-4'
          />
        ),
        isOn: categories.selectedValues.includes(category),
        onPick: () => void categories.toggle(category),
      }),
    ),
    ...(tags ?? []).map((tag): Candidate => ({
      id: `tagIds-${tag.id}`,
      filter: 'tagIds',
      label: tag.name,
      lead: (
        <span className='inline-grid size-4 shrink-0 place-items-center'>
          <TagDot color={tag.color} />
        </span>
      ),
      isOn: tagFilter.selectedValues.includes(tag.id),
      onPick: () => void tagFilter.toggle(tag.id),
    })),
    ...BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES.map((flow): Candidate => ({
      id: `cashFlows-${flow}`,
      filter: 'cashFlows',
      label: CASH_FLOW_LABELS[flow],
      isOn: cashFlows.getSelection(flow) === true,
      onPick: () => void cashFlows.toggle(flow),
    })),
    ...(showsAccountFilter ? accounts : []).map((account): Candidate => ({
      id: `bankAccountIds-${account.id}`,
      filter: 'bankAccountIds',
      label: account.label,
      words: `${account.name} ${account.bankName} ${account.currency}`,
      isOn: accountFilter.selectedValues.includes(account.id),
      onPick: () => void accountFilter.toggle(account.id),
    })),
    ...STATUS_FILTER_OPTIONS.map(({key, label}): Candidate => ({
      id: `status-${key}`,
      filter: 'status',
      label,
      isOn: status.isOn(key),
      onPick: () => status.toggle(key),
    })),
    ...BANK_TRANSACTION_CATEGORIZATION_SOURCES.map((source): Candidate => ({
      id: `categorySources-${source}`,
      filter: 'categorySources',
      label: formatBankTransactionCategorySource(source) ?? source,
      isOn: sources.selectedValues.includes(source),
      onPick: () => void sources.toggle(source),
    })),
  ].filter(
    (candidate) =>
      `${candidate.label} ${candidate.words ?? ''}`.toLowerCase().includes(needle) ||
      TRANSACTION_FILTERS[candidate.filter].label.toLowerCase().startsWith(needle),
  );
  // The server's answer for an earlier word stays out until it has answered this one.
  const isSearching =
    merchantQuery !== needle || merchants.isPending || merchants.isPlaceholderData;
  const found: Candidate[] = isSearching
    ? []
    : (merchants.data ?? []).map((group) => ({
        id: `merchantGroup-${group.id}`,
        filter: 'merchantGroup',
        label: group.name,
        isOn: merchant.isOn(group.id),
        onPick: () => merchant.toggle(group.id),
      }));

  const startsWithNeedle = (candidate: Candidate) =>
    Number(candidate.label.toLowerCase().startsWith(needle));
  const matches = [...local, ...found]
    .sort((a, b) => startsWithNeedle(b) - startsWithNeedle(a))
    .slice(0, MATCHES_SHOWN)
    .map(({filter, words: _words, lead, ...match}) => {
      const {label, icon: Icon} = TRANSACTION_FILTERS[filter];
      return {
        ...match,
        filter: label,
        lead: lead ?? <Icon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />,
      };
    });
  return {matches, isSearching};
}
