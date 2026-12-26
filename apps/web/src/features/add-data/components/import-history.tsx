import type {ComponentProps} from 'react';

import {Button} from '@/components/core/button';
import {StepPage} from '@/components/core/step-page';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {ImportsList} from '@/features/file-import/components/imports-list';

export function ImportHistory({
  onImport,
  onOpen,
}: {
  onImport?: () => void;
  onOpen: ComponentProps<typeof ImportsList>['onOpen'];
}) {
  const imports = useBankImports();
  return (
    <StepPage
      kicker='Statements'
      title='Import history'
      foot={onImport && <Button onClick={onImport}>Import a statement</Button>}
    >
      <ImportsList query={imports} onOpen={onOpen} />
    </StepPage>
  );
}
