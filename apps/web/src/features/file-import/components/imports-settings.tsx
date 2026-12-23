import type {ComponentProps} from 'react';

import {TextAction} from '@/components/shared/text-action';
import {ScrollingGroup} from '@/features/settings/components/pinned-settings';

import {useBankImports} from '../api/use-bank-imports';
import {ImportsList} from './imports-list';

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
