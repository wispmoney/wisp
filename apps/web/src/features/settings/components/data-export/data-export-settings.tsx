import type {DataExport} from '@wisp/contracts';
import {format} from 'date-fns';
import {CircleAlert, FileCheck, LoaderCircle} from 'lucide-react';
import {useId} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad, FailedLoadRoom} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {PropertyGroup} from '@/components/core/property-row';
import {type BoneRows, RowBones} from '@/components/core/row-bones';
import {TaskRow} from '@/components/core/task-row';
import {useIsOnline} from '@/hooks/use-connection';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {offlineReason} from '@/utils/offline-reason';

import {useDownloadDataExport, useLatestDataExport} from '../../api/use-data-export';
import {useOpenSettingsForm} from '../use-settings-form';

const until = (iso: string) => format(new Date(iso), 'EEE d MMM, HH:mm');
const LONGEST_UNTIL = '2026-09-30T00:00:00';
const OFFLINE = offlineReason('download');

const WORDS: Record<DataExport['status'], {title: string; detail?: string}> = {
  building: {title: 'Preparing your file…'},
  failed: {title: "Couldn't prepare your file", detail: 'Export your data again.'},
  ready: {title: 'Your file is ready'},
};
const said = ({title, detail}: {title: string; detail?: string}) =>
  detail ? `${title}. ${detail}` : title;

const EXPLAINED = (
  <p className='flex h-full items-center text-copy text-pretty text-ink-quiet'>
    A copy of everything in your account, to keep or to take elsewhere.
  </p>
);
const PREPARING = (
  <TaskRow icon={<LoaderCircle className='motion-safe:animate-spin' />} {...WORDS.building} />
);
const FAILED = <TaskRow tone='negative' icon={<CircleAlert />} {...WORDS.failed} />;

function Ready({
  expiresAt,
  busy = false,
  onDownload,
}: {
  expiresAt: string;
  busy?: boolean;
  onDownload?: () => void;
}) {
  const online = useIsOnline();
  const available = `Available until ${until(expiresAt)}.`;
  return (
    <TaskRow
      icon={<FileCheck />}
      {...WORDS.ready}
      detail={
        <HoldRoom as='text' room={[available, OFFLINE]}>
          {online ? available : OFFLINE}
        </HoldRoom>
      }
      action={{
        label: 'Download',
        press: {busy, busyLabel: 'Downloading…', locked: !online, onClick: onDownload},
      }}
    />
  );
}

const EXPORT_WORDS: BoneRows = [{...WORDS.ready, detail: 'Available until Wed 30 Sep, 00:00.'}];
const LOAD_FAILED = "Couldn't load your export";
const ROOM = [
  EXPLAINED,
  PREPARING,
  FAILED,
  <Ready key='ready' expiresAt={LONGEST_UNTIL} />,
  <FailedLoadRoom key='not-loaded' title={LOAD_FAILED} />,
];

function LatestExport({latest}: {latest: DataExport | null}) {
  const download = useDownloadDataExport();
  if (!latest) return EXPLAINED;
  if (latest.status === 'building') return PREPARING;
  if (latest.status === 'failed') return FAILED;
  return (
    <Ready
      expiresAt={latest.expiresAt!}
      busy={download.isPending}
      onDownload={() => download.mutate(latest)}
    />
  );
}

export function DataExportSettings() {
  const read = useLatestDataExport();
  const {data: latest} = read;
  const failure = useHeldFailure(read);
  const openForm = useOpenSettingsForm();
  const stateId = useId();
  const statusId = useId();
  const isOff = latest === undefined || latest?.status === 'building';
  const whyOffId = latest === undefined && failure ? stateId : statusId;
  const status = () => {
    if (latest) return said(WORDS[latest.status]);
    return latest === undefined && !failure ? 'Loading your export' : undefined;
  };

  const state = () => {
    if (latest !== undefined) return <LatestExport latest={latest} />;
    if (failure) return <FailedLoad size='line' title={LOAD_FAILED} failure={failure} />;
    return <RowBones look='wrapped' rows={EXPORT_WORDS} count={1} />;
  };
  return (
    <PropertyGroup
      title='Export'
      action={
        <Button
          variant='text'
          locked={isOff}
          aria-describedby={isOff ? whyOffId : undefined}
          onClick={({currentTarget}) => openForm({form: 'export-data'}, currentTarget)}
        >
          Export all data
        </Button>
      }
    >
      <HoldRoom room={ROOM}>
        <div id={stateId} className='h-full'>
          {state()}
        </div>
      </HoldRoom>
      <p id={statusId} role='status' className='sr-only'>
        {status()}
      </p>
    </PropertyGroup>
  );
}
