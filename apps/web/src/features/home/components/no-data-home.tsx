import {ChartNoAxesColumn, FileUp, Landmark, Repeat, Shapes} from 'lucide-react';
import {useEffect} from 'react';

import {type FillsIn, FillsInList} from '@/components/shared/fills-in-list';
import {Button} from '@/components/ui/button';
import {useAddData} from '@/features/add-data/use-add-data';
import {useCanDropFiles} from '@/features/file-import/components/drop-files';

const FILLS_IN: readonly FillsIn[] = [
  {
    icon: Shapes,
    title: 'Where your money goes',
    detail: 'Every transaction sorted into a category',
  },
  {
    icon: ChartNoAxesColumn,
    title: 'This month against your usual',
    detail: 'Once two full months are in',
  },
  {
    icon: Repeat,
    title: 'Bills before they arrive',
    detail: 'Once a payment has repeated a few times',
  },
];

export function NoDataHome() {
  const {setFirstRun} = useAddData();
  useEffect(() => {
    setFirstRun(true);
    return () => setFirstRun(false);
  }, [setFirstRun]);
  return (
    <>
      <AddFirstData />
      <FillsInList items={FILLS_IN} />
    </>
  );
}

function AddFirstData() {
  const {importOn, bankSync, openImport, openMenu, openConnect} = useAddData();
  const canDrop = useCanDropFiles();
  return (
    <section aria-labelledby='first-run-title' className='grid justify-items-start gap-1'>
      <h2 id='first-run-title' className='text-section-title text-balance'>
        See where your money goes, from one bank statement
      </h2>
      <p className='max-w-[62ch] text-body text-pretty text-muted-foreground'>
        Download a statement file from your bank&apos;s website and add it here. Wisp shows you how
        for your bank.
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
