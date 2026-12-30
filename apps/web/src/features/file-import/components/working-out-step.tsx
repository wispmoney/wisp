import {Button} from '@/components/core/button';
import {FoldBones} from '@/components/core/fold';
import {PreviewRowBones} from '@/components/core/preview-row';
import {StepHint} from '@/components/core/step-page';
import {FieldBones} from '@/components/shared/field-bones';

import {COLUMNS_TITLE} from '../utils/import-step';
import {previewCopy} from '../utils/layout-mapping';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {LISTED_AS} from './layout-bank-field';

const SHOWN_ROWS = {first: 5, last: 2};
const LONGEST_COPY = previewCopy({rowCount: Infinity, ...SHOWN_ROWS});

export function WorkingOutStep({
  file,
  files,
  bankId,
  onCancel,
}: {
  file: File;
  files: readonly File[];
  bankId: PickedBankId;
  onCancel: () => void;
}) {
  return (
    <ImportFrame
      setupStep={2}
      title={COLUMNS_TITLE}
      art={<ImportBankMark size='way' bank={pickedBank(bankId)} />}
      description={<FileWords files={[file]} />}
      body={
        <>
          <div aria-hidden className='pb-4.5'>
            <FieldBones words='Bank' hint={LISTED_AS} />
          </div>
          <div aria-hidden className='border-b border-rule'>
            <FoldBones />
            {files.length > 1 && <FoldBones />}
          </div>
          <div className='pt-4.5'>
            <StepHint working keepsRoomFor={LONGEST_COPY}>
              Working out the columns…
            </StepHint>
            <PreviewRowBones count={SHOWN_ROWS.first + SHOWN_ROWS.last} marked={false} />
          </div>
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
