import type {ComponentProps} from 'react';

import {Button} from '@/components/core/button';
import {PropertyGroup} from '@/components/core/property-row';

import {useBankImports} from '../api/use-bank-imports';
import {ImportsList} from './imports-list';

export function ImportsSettings({
  onImport,
  onOpen,
}: {
  onImport: ComponentProps<typeof Button>['onClick'];
  onOpen: ComponentProps<typeof ImportsList>['onOpen'];
}) {
  const imports = useBankImports();
  if (imports.state === 'off') return null;
  if (imports.state === 'unknown' && !imports.isFetching) return null;
  return (
    <PropertyGroup
      pinned
      title='Imports'
      action={
        <Button variant='text' onClick={onImport}>
          Import a file
        </Button>
      }
    >
      <ImportsList query={imports} onOpen={onOpen} />
    </PropertyGroup>
  );
}
