import type {ComponentProps} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoadRoom} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {PropertyGroup} from '@/components/core/property-row';
import {RowBones} from '@/components/core/row-bones';

import {useBankImports} from '../api/use-bank-imports';
import {IMPORTS_FAILED, ImportsList, NoImports} from './imports-list';

const ROOM = [
  <NoImports key='none' />,
  <RowBones key='one' count={1} />,
  <FailedLoadRoom key='failed' title={IMPORTS_FAILED} />,
];

export function ImportsSettings({
  onImport,
  onOpen,
}: {
  onImport: ComponentProps<typeof Button>['onClick'];
  onOpen: ComponentProps<typeof ImportsList>['onOpen'];
}) {
  const imports = useBankImports();
  if (imports.state === 'off') return null;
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
