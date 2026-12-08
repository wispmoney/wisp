import {Link, useNavigate} from '@tanstack/react-router';
import {FileUp, ReceiptText, SearchX} from 'lucide-react';

import {StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {useAddData} from '@/features/add-data/use-add-data';

import {useGetAllBankConnections} from '../api/use-get-all-bank-connections';
import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {isConnectedBank} from '../utils/bank-sync-status';
import {countActiveFilters} from '../utils/drill-filters';
import {BankTransactionLedgerPreview} from './bank-transaction-ledger';

const SEARCH_SHOWN = 40;

export function NoTransactionsYet() {
  const {bankSync, importOn, openImport} = useAddData();
  const {bankConnections} = useGetAllBankConnections();
  if (!bankSync)
    return (
      <StateMessage
        preview={<BankTransactionLedgerPreview />}
        icon={ReceiptText}
        title='No transactions yet'
        description='Import a statement file from your bank and its transactions appear here.'
      >
        {importOn && (
          <Button onClick={openImport}>
            <FileUp />
            Import a file
          </Button>
        )}
      </StateMessage>
    );
  const needsBank = bankConnections?.filter(isConnectedBank).length === 0;
  return (
    <StateMessage
      preview={<BankTransactionLedgerPreview />}
      icon={ReceiptText}
      title='No transactions yet'
      description={
        needsBank
          ? 'Connect a bank and its transactions appear here after the first sync.'
          : 'They appear here once your banks finish their first sync.'
      }
    >
      {needsBank && (
        <Button asChild>
          <Link to='/accounts'>Connect a bank</Link>
        </Button>
      )}
    </StateMessage>
  );
}

const noMatchDescription = (quoted: string | null, filterCount: number) => {
  if (!quoted) return 'No transactions match these filters.';
  if (filterCount > 0) return `Nothing matches ${quoted} with these filters.`;
  return `Nothing matches ${quoted}.`;
};

export function NoMatchingTransactions({
  filters,
  onClearFilters,
}: {
  filters: BankTransactionFilterParams;
  onClearFilters: () => void;
}) {
  const navigate = useNavigate({from: '/transactions/'});
  const filterCount = countActiveFilters(filters);
  const search = filters.search?.trim();
  // A long search is cut short; the search box above still holds all of it.
  const quoted = search
    ? `"${search.length > SEARCH_SHOWN ? `${search.slice(0, SEARCH_SHOWN)}…` : search}"`
    : null;
  // The chips above name the filters, so the description points at them rather than listing them.
  const description = noMatchDescription(quoted, filterCount);
  // Dropping only the date is a different way out when something else narrows the list too.
  const canWidenDates =
    Boolean(filters.date?.from || filters.date?.to) && (Boolean(search) || filterCount > 1);

  return (
    <StateMessage icon={SearchX} title='No matching transactions' description={description}>
      <Button variant='outline' onClick={onClearFilters}>
        Clear filters
      </Button>
      {canWidenDates && (
        <Button
          variant='ghost'
          onClick={() => void navigate({search: (prev) => ({...prev, date: undefined})})}
        >
          {search ? 'Search all dates' : 'Show all dates'}
        </Button>
      )}
    </StateMessage>
  );
}
