import {FileUp, Landmark} from 'lucide-react';
import {useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {BandMessage} from '@/components/shared/band-message';
import {useCanDropFiles} from '@/features/file-import/components/drop-files';
import {useStatementBankId} from '@/hooks/use-current-account';

import {useAddData} from '../use-add-data';
import {OTHER_WAYS, addYourFile} from '../utils/first-setup-copy';
import {AddDataReminder} from './add-data-reminder';

const WORDS = {
  home: {
    leadsHome: true,
    title: 'No data yet',
    rest: 'from your bank to see your spending, bills and balance here.',
  },
  transactions: {
    leadsHome: false,
    title: 'No transactions yet',
    rest: 'from your bank to see every transaction here, day by day.',
  },
  trends: {
    leadsHome: true,
    title: 'No data yet',
    rest: 'from your bank to see where your money goes, for any period.',
  },
  upcoming: {
    leadsHome: true,
    title: 'No bills found yet',
    rest: 'of a few months or more. Bills that repeat then show here before they are due.',
  },
  accounts: {
    leadsHome: false,
    title: 'No accounts yet',
    rest: 'from your bank to see its accounts and balances here.',
  },
} as const;

export function AddFirstData({page}: {page: keyof typeof WORDS}) {
  const {importOn, openImport, openBankFile, openMenu, openConnect, setFirstRun} = useAddData();
  const [offersImport] = useState(importOn);
  const statementBankId = useStatementBankId();
  const bankId = offersImport ? statementBankId : null;
  const canDrop = useCanDropFiles();
  const {title, rest, leadsHome} = WORDS[page];
  useEffect(() => {
    setFirstRun(leadsHome);
    return () => setFirstRun(false);
  }, [leadsHome, setFirstRun]);
  return (
    <BandMessage
      title={title}
      after={
        <>
          <div className='mt-5 flex flex-col gap-x-6 gap-y-1.5 wide:flex-row wide:items-center'>
            {offersImport ? (
              <Button
                width='content'
                data-return-fallback
                icon={<FileUp aria-hidden />}
                onClick={(event) => (bankId ? openBankFile(bankId, event) : openImport(event))}
              >
                {bankId ? addYourFile(bankId) : 'Add a statement'}
              </Button>
            ) : (
              <Button width='content' data-return-fallback onClick={openMenu}>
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
                  Connect a bank
                </Button>
              )}
            </span>
          </div>
          {offersImport && canDrop && (
            <p className='mt-2.5 text-detail text-balance text-ink-quiet'>
              Already have the file? Drop it anywhere on this page.
            </p>
          )}
          {page === 'home' && <AddDataReminder />}
        </>
      }
    >
      {`Add ${offersImport ? 'a statement file' : 'data'} ${rest}`}
    </BandMessage>
  );
}
