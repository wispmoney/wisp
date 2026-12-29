import {Button} from '@/components/core/button';
import {PreviewRowBones} from '@/components/core/preview-row';
import {StepHint} from '@/components/core/step-page';

import {COLUMNS_TITLE} from '../utils/import-step';
import {PREVIEW_COPY} from '../utils/layout-mapping';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';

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
      setupStep={2}
      title={COLUMNS_TITLE}
      art={<ImportBankMark size='way' bank={pickedBank(bankId)} />}
      description={<FileWords files={[file]} />}
      body={
        <>
          <StepHint working keepsRoomFor={PREVIEW_COPY}>
            Working out the columns…
          </StepHint>
          <PreviewRowBones count={SHOWN_ROWS} marked={false} />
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
