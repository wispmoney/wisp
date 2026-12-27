import {FailedLoad} from '@/components/core/failed-load';
import {RowBones} from '@/components/core/row-bones';

import {ImportFrame} from './import-frame';

export function LoadingImport() {
  return (
    <div role='status'>
      <span className='sr-only'>Loading your import…</span>
      <RowBones count={4} />
    </div>
  );
}

export function OpeningImport({error, onRetry}: {error: unknown; onRetry: () => void}) {
  return (
    <ImportFrame
      title='Your import'
      body={
        error === undefined ? (
          <LoadingImport />
        ) : (
          <FailedLoad title="Couldn't load this import" failure={{error, retry: onRetry}} />
        )
      }
    />
  );
}
