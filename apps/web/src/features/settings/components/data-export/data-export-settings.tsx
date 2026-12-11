import {Link} from '@tanstack/react-router';
import type {DataExport} from '@wisp/contracts';
import {format} from 'date-fns';

import {PendingLabel} from '@/components/shared/pending-label';
import {PropertyGroup} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import {cn} from '@/utils/cn';

import {useDownloadDataExport, useLatestDataExport} from '../../api/use-data-export';
import {DataExportDialog} from './data-export-dialog';

const until = (iso: string) => format(new Date(iso), 'EEE d MMM, HH:mm');

const ROW = 'flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/60 py-2';

function LatestExport({latest}: {latest: DataExport}) {
  const download = useDownloadDataExport();
  if (latest.status === 'building')
    return (
      <div role='status' className={ROW}>
        <span className='min-w-0'>
          <span className='flex items-center text-body'>
            <PendingLabel>Preparing your file…</PendingLabel>
          </span>
          <span className='block text-body-small text-muted-foreground'>
            You can leave this page. We email you when it&apos;s ready.
          </span>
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
        <span className='block text-body-small text-muted-foreground'>
          Download it until {until(latest.expiresAt!)}. After that, it&apos;s deleted.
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

export function DataExportSettings() {
  const {data: latest, isPending, isError, error, refetch} = useLatestDataExport();

  return (
    <PropertyGroup id='setting-export' title='Export'>
      {isError && (
        <LoadErrorState
          size='section'
          title="Couldn't load your export"
          error={error}
          onRetry={refetch}
        />
      )}
      {isPending && <Skeleton className='mt-2 h-14 w-full rounded-lg' />}
      {!isError && !isPending && (
        <>
          {latest && <LatestExport latest={latest} />}
          <div className={cn(ROW, 'items-start')}>
            <p className='min-w-0 flex-1 text-body-small text-muted-foreground'>
              A copy of everything in your account, to keep or to take elsewhere. Transactions come
              as a CSV you can import again, and everything else as JSON. For some transactions
              only, filter the{' '}
              <Link to='/transactions' className='underline underline-offset-2'>
                Transactions
              </Link>{' '}
              list and choose Export this view.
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
