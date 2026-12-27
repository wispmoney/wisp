import {FileUp, Landmark} from 'lucide-react';
import {useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {BandMessage} from '@/components/shared/band-message';
import {useCanDropFiles} from '@/features/file-import/components/drop-files';

import {useAddData} from '../use-add-data';

const WORDS = {
  home: {
    leadsHome: true,
    title: 'No data yet',
    detail: 'Add a statement file from your bank to see your spending, bills and balance here.',
  },
  transactions: {
    leadsHome: false,
    title: 'No transactions yet',
    detail: 'Add a statement file from your bank to see every payment here, day by day.',
  },
  trends: {
    leadsHome: true,
    title: 'No data yet',
    detail: 'Add a statement file from your bank to see where your money goes, for any period.',
  },
  upcoming: {
    leadsHome: true,
    title: 'No bills found yet',
    detail:
      'Add a statement file of a few months or more. Bills that repeat then show here before they are due.',
  },
  accounts: {
    leadsHome: false,
    title: 'No accounts yet',
    detail: 'Add a statement file from your bank to see its accounts and balances here.',
  },
} as const;

export function AddFirstData({page}: {page: keyof typeof WORDS}) {
  const {importOn, openImport, openMenu, openConnect, setFirstRun} = useAddData();
  const [offersImport] = useState(importOn);
  const canDrop = useCanDropFiles();
  const {title, detail, leadsHome} = WORDS[page];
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
            <Button
              width='content'
              icon={offersImport && <FileUp aria-hidden />}
              onClick={offersImport ? openImport : openMenu}
            >
              {offersImport ? 'Add a statement' : 'Add data'}
            </Button>
            <span className='flex justify-center'>
              <Button variant='text' icon={<Landmark aria-hidden />} onClick={openConnect}>
                Connect a bank
              </Button>
            </span>
          </div>
          {offersImport && canDrop && (
            <p className='mt-2.5 text-detail text-balance text-ink-quiet'>
              Already have the file? Drop it anywhere on this page.
            </p>
          )}
        </>
      }
    >
      {detail}
    </BandMessage>
  );
}
