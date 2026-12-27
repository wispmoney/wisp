import {useState} from 'react';

import {notice} from '@/components/core/notice';
import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {HttpError, errorCode, wasToasted} from '@/utils/api';

import {useBankImportBanks} from '../api/use-bank-import-banks';
import {OTHER_BANK, guessedBankChoice} from '../utils/layout-mapping';
import {ImportFrame} from './import-frame';
import {LayoutPreview} from './layout-preview';
import {type ImportStep} from './use-file-import';

const NO_BANKS: readonly string[] = [];

export function PreviewStep({
  step,
  isReading,
  onTyped,
  onConfirm,
  onReject,
}: {
  step: Extract<ImportStep, {kind: 'preview'}>;
  isReading: boolean;
  onTyped: (typed: Extract<ImportStep, {kind: 'preview'}>['typed']) => void;
  onConfirm: (request: {bankName: string; currency?: string}) => Promise<void>;
  onReject: () => void;
}) {
  const {proposal, typed} = step;
  const type = (part: typeof typed) => onTyped({...typed, ...part});
  const [isSaving, setIsSaving] = useState(false);
  const pending = isSaving || isReading;
  const bankList = useBankImportBanks(proposal.id, {enabled: !pending});
  const banks = bankList.data ?? NO_BANKS;
  const bankChoice = typed?.bank ?? guessedBankChoice(proposal.bankName, banks);
  const otherBankName = typed?.otherBankName ?? proposal.bankName ?? '';
  const bankName = () => {
    if (!bankList.isSuccess) return '';
    if (bankChoice === OTHER_BANK) return otherBankName;
    return bankChoice;
  };
  const currency = typed?.currency ?? proposal.defaultCurrency;
  const [bankError, setBankError] = useState<string | null>(null);
  const name = bankName().trim();
  const bankOptions = () => {
    if (bankList.isSuccess) return banks;
    if (bankList.isError) return {error: bankList.error, retry: bankList.refetch};
    return 'pending' as const;
  };

  const confirm = async () => {
    setIsSaving(true);
    try {
      await onConfirm({bankName: name, ...(proposal.currencyNeeded ? {currency} : {})});
    } catch (error) {
      setIsSaving(false);
      if (wasToasted(error)) return;
      if (
        error instanceof HttpError &&
        errorCode(error, ['bank_name_reserved', 'currency_needed'])
      ) {
        setBankError(error.message);
        return;
      }
      notice.failure("Couldn't save this layout", {
        description: 'Try again in a moment.',
        id: 'bank-import-layout-confirm-failed',
      });
    }
  };

  return (
    <ImportFrame
      title='Check the columns'
      description='These are the first and last transactions of your file, as they would be imported.'
      body={
        <LayoutPreview
          proposal={proposal}
          banks={bankOptions()}
          bankChoice={bankChoice}
          onBankChoice={(value) => {
            type({bank: value});
            setBankError(null);
          }}
          otherBankName={otherBankName}
          onOtherBankName={(value) => {
            type({otherBankName: value});
            setBankError(null);
          }}
          bankError={bankError}
          currency={currency}
          onCurrency={(value) => type({currency: value})}
          disabled={pending}
        />
      }
      footer={
        <>
          <Button
            variant='outline'
            onClick={onReject}
            disabled={pending}
            className='order-2 wide:order-1'
          >
            Not right
          </Button>
          <Button
            disabled={pending || name.length === 0}
            onClick={() => void confirm()}
            className='order-1 wide:order-2'
          >
            {pending ? <PendingLabel>Importing…</PendingLabel> : 'Looks right'}
          </Button>
        </>
      }
    />
  );
}
