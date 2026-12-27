import type {ComponentProps} from 'react';

import {TextAction} from '@/components/shared/text-action';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {ImportsList} from '@/features/file-import/components/imports-list';

import {ScrollingGroup} from './pinned-settings';

export function ImportsSettings({
  onImport,
  onOpen,
}: {
  onImport: ComponentProps<typeof TextAction>['onClick'];
  onOpen: ComponentProps<typeof ImportsList>['onOpen'];
}) {
  const imports = useBankImports();
  if (imports.state === 'off') return null;
  if (imports.state === 'unknown' && !imports.isFetching) return null;
  return (
    <ScrollingGroup
      title='Imports'
      action={<TextAction onClick={onImport}>Import a file</TextAction>}
    >
      <ImportsList query={imports} onOpen={onOpen} />
    </ScrollingGroup>
  );
}
