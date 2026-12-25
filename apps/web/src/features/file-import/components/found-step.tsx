import {Check} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/ui/button';
import {accountName} from '@/features/banking/utils/bank-account-name';

import {plural} from '../utils/import-format';
import {FoundAccounts} from './found-accounts';
import {FailureAlert} from './import-failure';
import {ImportFrame} from './import-frame';
import {FOUND_TITLE, type ImportStep} from './use-file-import';

export function FoundStep({
  step,
  onBack,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'found'}>;
  onBack: () => void;
  onImport: (names: readonly string[]) => void;
}) {
  const {preview} = step;
  const [names, setNames] = useState(
    () => step.names ?? preview.accounts.map((account) => accountName(account)),
  );
  return (
    <ImportFrame
      title={FOUND_TITLE}
      onBack={onBack}
      backLabel='Back to the files'
      body={
        <div className='grid grid-cols-1 gap-4'>
          <FoundAccounts
            preview={preview}
            names={names}
            onName={(index, name) =>
              setNames((current) => current.map((value, at) => (at === index ? name : value)))
            }
          />
          {step.failure && <FailureAlert failure={step.failure} onRetry={() => onImport(names)} />}
        </div>
      }
      footer={
        <Button onClick={() => onImport(names)}>
          <Check aria-hidden='true' />
          Import {plural(preview.rowCount, 'transaction')}
        </Button>
      }
    />
  );
}
