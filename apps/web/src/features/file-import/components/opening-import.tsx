import {FailedLoad} from '@/components/core/failed-load';
import {RowBones} from '@/components/core/row-bones';

import {ImportFrame} from './import-frame';

export function OpeningImport({error, onRetry}: {error: unknown; onRetry: () => void}) {
  return (
    <ImportFrame
      title='Your import'
      body={
        error === undefined ? (
          <div role='status'>
            <span className='sr-only'>Loading your import…</span>
            <RowBones count={4} />
          </div>
        ) : (
          <FailedLoad title="Couldn't load this import" failure={{error, retry: onRetry}} />
        )
      }
    />
  );
}
