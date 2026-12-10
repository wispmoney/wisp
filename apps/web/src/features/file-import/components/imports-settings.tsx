import {useAddData} from '@/features/add-data/use-add-data';
import {SettingsGroup} from '@/features/settings/components/settings-group';

import {useBankImports} from '../api/use-bank-imports';
import {ImportsList} from './imports-list';

/** Settings › Data: every import across accounts, to find one to look at or undo. Nothing while import is off. */
export function ImportsSettings() {
  const imports = useBankImports();
  const addData = useAddData();
  if (imports.state === 'off') return null;
  if (imports.state === 'unknown' && !imports.isFetching) return null;
  return (
    <SettingsGroup
      id='imports-heading'
      title='Imports'
      description='Every statement file you imported. Open one to see what it added or to undo it.'
    >
      <ImportsList
        query={imports}
        onOpen={(summary, event) => addData.showImport({kind: 'summary', summary}, event)}
      />
    </SettingsGroup>
  );
}
