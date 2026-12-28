import {
  BANK_ACCOUNT_BANK_NAME_MAX_LENGTH,
  type BankAccount,
  type BankConnection,
  bankNameKey,
} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {SearchList} from '@/components/core/search-list';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {BankMark} from '@/features/banking/components/bank-mark';
import {useUpdateBankAccount} from '@/features/file-import/api/use-bank-account-settings';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {offlineReason} from '@/utils/offline-reason';

export function BankStep({
  account,
  connection,
  banks,
  onDone,
}: {
  account: BankAccount;
  connection: BankConnection;
  banks: string[];
  onDone: () => void;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const online = useIsOnline();
  const artwork = useBankArtwork(banks);
  const failure = useFailureInPlace("Couldn't change the bank. Try again.");
  const {updateBankAccount, isPending} = useUpdateBankAccount({failsInPlace: true});
  const typed = query.trim();
  const isListed = banks.some((bank) => bankNameKey(bank) === bankNameKey(typed));
  const isAccounts = (bank: string) =>
    !!account.bankName && bankNameKey(bank) === bankNameKey(account.bankName);

  const pick = async (bankName: string) => {
    if (isPending || !online) return;
    if (isAccounts(bankName)) return onDone();
    setPicked(bankName);
    const report = failure.attempt();
    try {
      await updateBankAccount({connectionId: connection.id, accountId: account.id, bankName});
      onDone();
    } catch (error) {
      report(error);
    }
  };
  const hasTypedFailed = picked === typed && failure.failed;
  return (
    <div className='relative flex min-h-tag-list flex-col gap-2'>
      <SearchList
        label='Search or type a bank'
        items={banks
          .filter((bank) => bank.toLowerCase().includes(typed.toLowerCase()))
          .map((bank) => ({
            value: bank,
            label: bank,
            mark: <BankMark name={bank} artwork={artwork(bank)} />,
          }))}
        maxLength={BANK_ACCOUNT_BANK_NAME_MAX_LENGTH}
        empty={typed ? 'No bank with this name yet' : 'Type the name of the bank.'}
        value={banks.find(isAccounts) ?? null}
        saves={{
          item: picked,
          saving: isPending,
          failure: failure.inPlace,
          locked: (bank) => {
            if (!online) return 'off';
            return isPending && bank !== picked ? 'saving' : undefined;
          },
        }}
        onQueryChange={setQuery}
        onValueChange={(bank) => void pick(bank)}
      />
      {typed && !isListed && (
        <Button
          variant='text'
          className='self-start'
          icon={<Plus />}
          busy={isPending && picked === typed}
          busyLabel='Saving…'
          disabled={!online}
          onClick={() => void pick(typed)}
        >
          {online ? `Use "${typed}"` : offlineReason('save')}
        </Button>
      )}
      {hasTypedFailed && !isListed && (
        <p role='alert' className='text-detail text-negative'>
          {failure.inPlace.text}
        </p>
      )}
      <p className='text-detail text-balance text-ink-quiet'>
        Files you import into this account later need to come from this bank.
      </p>
    </div>
  );
}
