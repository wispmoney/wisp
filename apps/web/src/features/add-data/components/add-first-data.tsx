import {FileUp, Landmark} from 'lucide-react';
import {type ReactNode, useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {BandMessage} from '@/components/shared/band-message';
import {useCanDropFiles} from '@/features/file-import/components/drop-files';
import {useStatementBankId} from '@/hooks/use-current-account';

import {useAddData} from '../use-add-data';
import {OTHER_WAYS, addYourFile} from '../utils/first-setup-copy';

export function AddFirstData({after}: {after?: ReactNode}) {
  const {importOn, openImport, openBankFile, openMenu, openConnect, setFirstRun} = useAddData();
  const [offersImport] = useState(importOn);
  const statementBankId = useStatementBankId();
  const bankId = offersImport ? statementBankId : null;
  const canDrop = useCanDropFiles();
  useEffect(() => {
    setFirstRun(true);
    return () => setFirstRun(false);
  }, [setFirstRun]);
  return (
    <BandMessage
      title='See where your money goes, from one bank statement'
      after={
        <>
          <div className='mt-5 flex flex-col gap-x-6 gap-y-1.5 wide:flex-row wide:items-center'>
            {offersImport ? (
              <Button
                width='content'
                icon={<FileUp aria-hidden />}
                onClick={(event) => (bankId ? openBankFile(bankId, event) : openImport(event))}
              >
                {bankId ? addYourFile(bankId) : 'Choose your bank'}
              </Button>
            ) : (
              <Button width='content' onClick={openMenu}>
                Add data
              </Button>
            )}
            <span className='flex justify-center'>
              {bankId ? (
                <Button variant='text' onClick={openMenu}>
                  {OTHER_WAYS}
                </Button>
              ) : (
                <Button variant='text' icon={<Landmark aria-hidden />} onClick={openConnect}>
                  {offersImport ? 'Connect a bank instead' : 'Connect a bank'}
                </Button>
              )}
            </span>
          </div>
          {offersImport && canDrop && (
            <p className='mt-2.5 text-detail text-balance text-ink-quiet'>
              Already have the file? Drop it anywhere on this page.
            </p>
          )}
          {after}
        </>
      }
    >
      Download a statement file from your bank&apos;s website and add it here. You&apos;ll see the
      steps for your bank.
    </BandMessage>
  );
}
