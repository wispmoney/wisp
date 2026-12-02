import {Link} from '@tanstack/react-router';
import type {DataExport} from '@wisp/contracts';

import {PendingLabel} from '@/components/shared/pending-label';
import {LoadErrorState} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';

import {useDownloadDataExport, useLatestDataExport} from '../../api/use-data-export';
import {SettingsGroup, SettingsList, SettingsRowButton} from '../settings-group';
import {DataExportDialog} from './data-export-dialog';

const until = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

function LatestExport({latest}: {latest: DataExport}) {
  const download = useDownloadDataExport();
  if (latest.status === 'building')
    return (
      <div role='status' className='min-h-16 px-4 py-3'>
        <p className='text-body font-medium'>
          <PendingLabel>Preparing your file…</PendingLabel>
        </p>
        <p className='mt-0.5 text-body-small text-muted-foreground'>
          You can leave this page. We email you when it&apos;s ready.
        </p>
      </div>
    );
  if (latest.status === 'failed')
    return (
      <div role='status' className='min-h-16 px-4 py-3'>
        <p className='text-body font-medium'>Couldn&apos;t prepare your file</p>
        <p className='mt-0.5 text-body-small text-muted-foreground'>Export your data again.</p>
      </div>
    );
  return (
    <div className='flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3'>
      <div role='status' className='min-w-0'>
        <p className='text-body font-medium'>Your file is ready</p>
        <p className='mt-0.5 text-body-small text-muted-foreground'>
          Download it until {until(latest.expiresAt!)}. After that, it&apos;s deleted.
        </p>
      </div>
      <Button
        type='button'
        variant='outline'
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
    <SettingsGroup
      id='data-export-heading'
      title='Export'
      description='A copy of everything in your account, to keep or to take elsewhere.'
    >
      {isError ? (
        <LoadErrorState title="Couldn't load your export" error={error} onRetry={refetch} />
      ) : (
        <div className='space-y-3'>
          <SettingsList>
            {isPending ? (
              <Skeleton className='h-16 w-full rounded-none' />
            ) : (
              <>
                {latest && <LatestExport latest={latest} />}
                <DataExportDialog>
                  <SettingsRowButton
                    label='Export all data'
                    value='Transactions as a CSV you can import again, and everything else as JSON.'
                    disabled={latest?.status === 'building'}
                    data-testid='data-export-button'
                  />
                </DataExportDialog>
              </>
            )}
          </SettingsList>
          <p className='px-4 text-body-small text-muted-foreground'>
            For some transactions only, filter the{' '}
            <Link to='/transactions' className='underline underline-offset-2'>
              Transactions
            </Link>{' '}
            list and choose Export this view.
          </p>
        </div>
      )}
    </SettingsGroup>
  );
}
