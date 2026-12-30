import {
  BANK_ACCOUNT_BANK_NAME_MAX_LENGTH,
  type BankAccount,
  type BankConnection,
  bankNameKey,
  bankNameSpelling,
  bankSearchNames,
} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {SearchList} from '@/components/core/search-list';
import {useUpdateBankAccount} from '@/features/banking/api/use-bank-account-settings';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {BankMark} from '@/features/banking/components/bank-mark';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {offlineReason} from '@/utils/offline-reason';
import {matchesSearch} from '@/utils/text-search';

const SAME_BANK = 'Files you import into this account later need to come from this bank.';
const OFFLINE = offlineReason('save');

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
  const found = banks.filter((bank) =>
    matchesSearch(bankSearchNames(bank).join(' '), bankNameSpelling(typed)),
  );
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
  const hasTypedFailed = !isListed && picked === typed && failure.failed;
  return (
    <form
      noValidate
      className='relative flex min-h-tag-list flex-col gap-2'
      onSubmit={(event) => {
        event.preventDefault();
        if (typed && found.length === 0) void pick(typed);
      }}
    >
      <SearchList
        label='Search or type a bank'
        line={
          <HoldRoom as='text' room={[SAME_BANK, OFFLINE]}>
            <span role='status'>{!online && OFFLINE}</span>
            {online && SAME_BANK}
          </HoldRoom>
        }
        items={found.map((bank) => ({
          value: bank,
          label: bank,
          mark: <BankMark name={bank} artwork={artwork(bank)} />,
        }))}
        maxLength={BANK_ACCOUNT_BANK_NAME_MAX_LENGTH}
        what='bank'
        help='Use the name you typed, or try another word.'
        hasOwnStep
        empty='Type the name of the bank'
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
      <FailingLine
        failure={{...failure.inPlace, text: hasTypedFailed ? failure.inPlace.text : undefined}}
      >
        {null}
      </FailingLine>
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
          {hasTypedFailed ? 'Try again' : `Use "${typed}"`}
        </Button>
      )}
    </form>
  );
}
