import type {DataExport} from '@wisp/contracts';
import {format} from 'date-fns';
import {useState} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {PropertyGroup} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {Bone, SentenceBone, TextBone} from '@/features/dashboard/components/loading';
import {useKnownSize} from '@/hooks/use-known-size';
import {cn} from '@/utils/cn';

import {useDownloadDataExport, useLatestDataExport} from '../../api/use-data-export';
import {LoadingShape} from '../list-bones';
import {DataExportDialog} from './data-export-dialog';

const until = (iso: string) => format(new Date(iso), 'EEE d MMM, HH:mm');

const ROW = 'flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/60 py-2';

function LatestExport({latest}: {latest: DataExport}) {
  const download = useDownloadDataExport();
  if (latest.status === 'building')
    return (
      <div role='status' className={ROW}>
        <span className='flex items-center text-body'>
          <PendingLabel>Preparing your file…</PendingLabel>
        </span>
      </div>
    );
  if (latest.status === 'failed')
    return (
      <div role='status' className={ROW}>
        <span className='min-w-0'>
          <span className='block text-body'>Couldn&apos;t prepare your file</span>
          <span className='block text-body-small text-muted-foreground'>
            Export your data again.
          </span>
        </span>
      </div>
    );
  return (
    <div className={ROW}>
      <span role='status' className='min-w-0 flex-1'>
        <span className='block text-body'>Your file is ready</span>
        {/* "Downloading…" widens the button; cut short meanwhile, this line doesn't wrap and move the row. */}
        <span
          className={cn(
            'block text-body-small text-muted-foreground',
            download.isPending && 'truncate',
          )}
        >
          Available until {until(latest.expiresAt!)}.
        </span>
      </span>
      <Button
        type='button'
        disabled={download.isPending}
        onClick={() => download.mutate(latest)}
        data-testid='data-export-download'
      >
        {download.isPending ? <PendingLabel>Downloading…</PendingLabel> : 'Download'}
      </Button>
    </div>
  );
}

function LatestExportBone() {
  return (
    <LoadingShape label='Loading your export'>
      <div aria-hidden='true' className={ROW}>
        <span className='min-w-0 flex-1'>
          <span className='block text-body'>
            <TextBone className='w-[9em]' />
          </span>
          <span className='block text-body-small'>
            <SentenceBone>Available until Wed 30 Sep, 00:00.</SentenceBone>
          </span>
        </span>
        <Bone className='h-8 w-21.5 rounded-md max-sm:h-11 pointer-coarse:h-11' />
      </div>
    </LoadingShape>
  );
}

const HOUR = 60 * 60 * 1000;

/** Whether a file was there when this last loaded, and is not past its time since. */
function useExpectedExport(latest: DataExport | null | undefined) {
  const [now] = useState(() => Date.now());
  const expectedUntil = () => {
    if (latest === undefined) return undefined;
    if (latest === null) return 0;
    return latest.expiresAt ? Date.parse(latest.expiresAt) : now + HOUR;
  };
  return (useKnownSize('export-until', expectedUntil()) ?? 0) > now;
}

export function DataExportSettings() {
  const {data: latest, isPending, isError, error, refetch} = useLatestDataExport();
  const expected = useExpectedExport(latest);

  return (
    <PropertyGroup title='Export'>
      {isError && (
        <LoadErrorState
          size='section'
          title="Couldn't load your export"
          error={error}
          onRetry={refetch}
        />
      )}
      {!isError && (
        <>
          {isPending && expected && <LatestExportBone />}
          {latest && <LatestExport latest={latest} />}
          <div className={ROW}>
            <p className='min-w-0 flex-1 text-body-small text-muted-foreground'>
              A copy of everything in your account, to keep or to take elsewhere.
            </p>
            <DataExportDialog>
              <TextAction
                className='-mr-2 shrink-0'
                disabled={latest?.status === 'building'}
                data-testid='data-export-button'
              >
                Export all data
              </TextAction>
            </DataExportDialog>
          </div>
        </>
      )}
    </PropertyGroup>
  );
}
