import {FailedLoad} from '@/components/core/failed-load';
import {LineBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';

import {ImportFrame} from './import-frame';

const FIRST_BONES = 4;
const PHONE_BONES = 12;

export function LoadingImport() {
  return (
    <div role='status'>
      <span className='sr-only'>Loading your import…</span>
      <RowBones count={FIRST_BONES} />
      <div className='wide:hidden'>
        <RowBones count={PHONE_BONES - FIRST_BONES} />
      </div>
    </div>
  );
}

export function OpeningImport({
  isSummary,
  error,
  onRetry,
}: {
  isSummary: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <ImportFrame
      title='Your import'
      art={isSummary && <LineBone className='size-way-mark' />}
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
