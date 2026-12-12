import {FileUp, Landmark} from 'lucide-react';
import {useEffect} from 'react';

import {Button} from '@/components/ui/button';
import {useCanDropFiles} from '@/features/file-import/components/drop-files';

import {useAddData} from '../use-add-data';

/** The pitch in place of a page's headline figures before there is any data, with the ways to add some. */
export function AddFirstData() {
  const {importOn, bankSync, openImport, openMenu, openConnect, setFirstRun} = useAddData();
  const canDrop = useCanDropFiles();
  useEffect(() => {
    setFirstRun(true);
    return () => setFirstRun(false);
  }, [setFirstRun]);
  return (
    <section aria-labelledby='first-run-title' className='grid justify-items-start gap-1'>
      <h2 id='first-run-title' className='text-section-title text-balance'>
        See where your money goes, from one bank statement
      </h2>
      <p className='max-w-[62ch] text-body text-pretty text-muted-foreground'>
        Download a statement file from your bank&apos;s website and add it here. You&apos;ll see the
        steps for your bank.
      </p>
      <div className='mt-4 flex flex-wrap items-center gap-2 max-sm:w-full max-sm:flex-col max-sm:items-stretch'>
        {importOn ? (
          <Button onClick={(event) => openImport(event)}>
            <FileUp aria-hidden='true' />
            Choose your bank
          </Button>
        ) : (
          <Button onClick={(event) => openMenu(event)}>Add data</Button>
        )}
        {importOn && bankSync && (
          <Button variant='ghost' onClick={(event) => openConnect(event)}>
            <Landmark aria-hidden='true' />
            Connect a bank instead
          </Button>
        )}
      </div>
      {importOn && canDrop && (
        <p data-testid='first-run-drop-hint' className='mt-2 text-body-small text-muted-foreground'>
          Already have the file? Drop it anywhere on this page.
        </p>
      )}
    </section>
  );
}
