import type {ComponentProps} from 'react';

import {Button} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {PropertyGroup} from '@/components/core/property-row';
import {RowBones} from '@/components/core/row-bones';

import {useBankImports} from '../api/use-bank-imports';
import {ImportsList, NoImports} from './imports-list';

const ROOM = [<NoImports key='none' />, <RowBones key='one' count={1} />];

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
          Add a statement
        </Button>
      }
    >
      <HoldRoom room={ROOM}>
        <ImportsList query={imports} onOpen={onOpen} />
      </HoldRoom>
    </PropertyGroup>
  );
}
