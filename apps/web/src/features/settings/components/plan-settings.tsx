import {FileUp, Landmark} from 'lucide-react';

import {Button} from '@/components/core/button';
import {useAddData} from '@/features/add-data/use-add-data';

export function PlanSettings() {
  const {bankSync, importOn, awaitsImportAnswer, openConnect, openImport} = useAddData();
  return (
    <div className='font-text'>
      <p className='max-w-message text-copy text-balance text-ink-soft'>
        {bankSync
          ? 'Bank sync is on. A connected bank sends new transactions to Wisp by itself.'
          : "Bank sync isn't available yet. You can import statement files until then."}
      </p>
      {!bankSync && (
        <p className='mt-2 max-w-message text-copy text-balance text-ink-quiet'>
          With bank sync, a connected bank sends new transactions to Wisp by itself.
        </p>
      )}
      {bankSync && (
        <div className='mt-5'>
          <Button width='content' icon={<Landmark aria-hidden />} onClick={openConnect}>
            Connect a bank
          </Button>
        </div>
      )}
      {!bankSync && (importOn || awaitsImportAnswer) && (
        <div className='mt-5'>
          <Button width='content' icon={<FileUp aria-hidden />} onClick={openImport}>
            Import a statement file
          </Button>
        </div>
      )}
    </div>
  );
}
