import {FileUp, Landmark} from 'lucide-react';
import {useEffect} from 'react';

import {Button} from '@/components/core/button';
import {BandMessage} from '@/components/shared/band-message';
import {useCanDropFiles} from '@/features/file-import/components/drop-files';

import {useAddData} from '../use-add-data';

export function AddFirstData() {
  const {importOn, importSettled, bankSync, openImport, openMenu, openConnect, setFirstRun} =
    useAddData();
  const offersImport = importOn || !importSettled;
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
              <Button width='content' icon={<FileUp aria-hidden />} onClick={openImport}>
                Choose your bank
              </Button>
            ) : (
              <Button width='content' onClick={openMenu}>
                Add data
              </Button>
            )}
            {offersImport && bankSync && (
              <span className='flex justify-center'>
                <Button variant='text' icon={<Landmark aria-hidden />} onClick={openConnect}>
                  Connect a bank instead
                </Button>
              </span>
            )}
          </div>
          {offersImport && canDrop && (
            <p className='mt-2.5 text-detail text-pretty text-ink-quiet'>
              Already have the file? Drop it anywhere on this page.
            </p>
          )}
        </>
      }
    >
      Download a statement file from your bank&apos;s website and add it here. You&apos;ll see the
      steps for your bank.
    </BandMessage>
  );
}
