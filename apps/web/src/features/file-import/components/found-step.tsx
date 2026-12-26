import {Check} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/ui/button';
import {accountName} from '@/features/banking/utils/bank-account-name';

import {plural} from '../utils/import-format';
import {FoundAccounts} from './found-accounts';
import {ImportProblem} from './import-failure';
import {ImportFrame} from './import-frame';
import {FOUND_TITLE, type ImportStep} from './use-file-import';

export function FoundStep({
  step,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'found'}>;
  onImport: (names: readonly string[]) => void;
}) {
  const {preview} = step;
  const [names, setNames] = useState(
    () => step.names ?? preview.accounts.map((account) => accountName(account)),
  );
  return (
    <ImportFrame
      title={FOUND_TITLE}
      body={
        <div className='grid grid-cols-1 gap-4'>
          <FoundAccounts
            preview={preview}
            names={names}
            onName={(index, name) =>
              setNames((current) => current.map((value, at) => (at === index ? name : value)))
            }
          />
          {step.failure && (
            <ImportProblem
              failure={step.failure}
              names={step.files.map(({name}) => name)}
              kept='names'
              actions={<Button onClick={() => onImport(names)}>Try again</Button>}
            />
          )}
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
