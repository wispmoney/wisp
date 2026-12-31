import {FileUp} from 'lucide-react';

import {FailedLoad} from '@/components/core/failed-load';
import {LineBone} from '@/components/core/line-bone';
import {Mark} from '@/components/core/mark';
import {RowBones} from '@/components/core/row-bones';
import {LoadingLabel} from '@/components/shared/loading';

import {ImportFrame} from './import-frame';

const FIRST_BONES = 4;
const PHONE_BONES = 12;

export function LoadingImport() {
  return (
    <div role='status'>
      <LoadingLabel>Loading your import…</LoadingLabel>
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
  const mark =
    error === undefined ? (
      <LineBone className='size-way-mark' />
    ) : (
      <Mark size='way' icon={<FileUp />} />
    );
  return (
    <ImportFrame
      title='Your import'
      art={isSummary && mark}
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
