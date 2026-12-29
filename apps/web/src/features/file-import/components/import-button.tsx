import {Button} from '@/components/core/button';
import {countLabel} from '@/utils/count-label';

import type {ImportStep} from '../utils/import-step';

export function ImportButton({
  step: {preview, files, failure},
  isImporting,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'found'}>;
  isImporting: boolean;
  onImport: () => void;
}) {
  const words = () => {
    if (failure) return 'Try again';
    if (preview.rowsAdded > 0) return `Import ${countLabel(preview.rowsAdded, 'transaction')}`;
    return files.length === 1 ? 'Import this file' : 'Import these files';
  };
  return (
    <Button
      busy={isImporting}
      busyLabel='Importing…'
      failed={failure !== undefined}
      onClick={onImport}
    >
      {words()}
    </Button>
  );
}
