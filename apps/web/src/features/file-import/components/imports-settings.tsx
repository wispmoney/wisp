import {PropertyGroup} from '@/components/shared/property-list';
import {useAddData} from '@/features/add-data/use-add-data';

import {useBankImports} from '../api/use-bank-imports';
import {ImportsList} from './imports-list';

/** Settings › Your data: every import across accounts, to find one to look at or undo. Nothing while import is off. */
export function ImportsSettings() {
  const imports = useBankImports();
  const addData = useAddData();
  if (imports.state === 'off') return null;
  if (imports.state === 'unknown' && !imports.isFetching) return null;
  return (
    <PropertyGroup
      id='setting-imports'
      title='Imports'
      description='Every statement file you imported. Open one to see what it added or to undo it.'
    >
      <ImportsList
        query={imports}
        onOpen={(summary, event) => addData.showImport({kind: 'summary', summary}, event)}
      />
    </PropertyGroup>
  );
}
