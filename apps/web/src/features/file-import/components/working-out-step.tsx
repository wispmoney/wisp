import {LoaderCircle} from 'lucide-react';

import {Button} from '@/components/core/button';
import {RowBones} from '@/components/core/row-bones';

import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {COLUMNS_TITLE} from './use-file-import';

const SHOWN_ROWS = 7;

export function WorkingOutStep({
  file,
  bankId,
  onCancel,
}: {
  file: File;
  bankId: PickedBankId;
  onCancel: () => void;
}) {
  return (
    <ImportFrame
      title={COLUMNS_TITLE}
      art={<ImportBankMark large bank={pickedBank(bankId)} />}
      description={<FileWords files={[file]} />}
      body={
        <>
          <p
            role='status'
            className='flex items-start gap-2.5 pb-2 font-text text-copy text-pretty text-ink-soft'
          >
            <span className='flex h-[1lh] shrink-0 items-center'>
              <LoaderCircle
                aria-hidden
                className='size-4 icon-stroke text-action motion-safe:animate-spin'
              />
            </span>
            Working out the columns…
          </p>
          <RowBones count={SHOWN_ROWS} />
        </>
      }
      foot={
        <Button variant='text' onClick={onCancel}>
          Cancel
        </Button>
      }
    />
  );
}
