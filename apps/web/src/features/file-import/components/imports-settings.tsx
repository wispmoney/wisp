import {PropertyGroup} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';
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
      action={
        <TextAction
          className='-my-1 -mr-2 shrink-0 max-sm:-my-3 pointer-coarse:-my-3'
          onClick={(event) => addData.openImport(event)}
        >
          Import a file
        </TextAction>
      }
    >
      <ImportsList
        query={imports}
        onOpen={(summary, event) => addData.showImport({kind: 'summary', summary}, event)}
      />
    </PropertyGroup>
  );
}
