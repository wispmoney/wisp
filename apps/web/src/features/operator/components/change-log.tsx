import type {OperatorChange, OperatorChanges, OperatorControl} from '@wisp/contracts';
import {format} from 'date-fns';

import {TableBones} from '@/components/core/data-table';
import {FailedLoad} from '@/components/core/failed-load';

import {Empty, Part, type SectionRead} from './stats-section';

const CONTROL_LABELS: Record<OperatorControl, string> = {
  support_banner: 'Support banner',
  sign_up_daily_limit: 'Daily sign-up limit',
  not_counted: 'Not counted',
  demo_open: 'Demo',
  demo_limit: 'Demos at once',
};

function changeValue({control, value}: OperatorChange) {
  if (control === 'not_counted') return value === 'set' ? 'Left out' : 'Counted again';
  if (control === 'demo_open') return value === 'open' ? 'Opened' : 'Closed';
  if (control === 'support_banner' && value === '') return 'Removed';
  return value;
}

export function ChangeLog({
  changes: {data, failure},
  isOpen,
}: {
  changes: SectionRead<OperatorChanges>;
  isOpen: boolean;
}) {
  const content = () => {
    if (isOpen && data)
      return (
        <>
          {data.changes.length === 0 ? (
            <Empty>No changes yet.</Empty>
          ) : (
            <ChangeList changes={data.changes} />
          )}
          {failure && (
            <FailedLoad size='line' title="Couldn't update the changes" failure={failure} />
          )}
        </>
      );
    if (isOpen && failure)
      return <FailedLoad title="Couldn't load the changes" failure={failure} />;
    return <TableBones count={4} />;
  };
  return <Part title='Latest changes'>{content()}</Part>;
}

function ChangeList({changes}: {changes: OperatorChange[]}) {
  return (
    <ul aria-label='Latest changes'>
      {changes.map((change, index) => (
        <li
          key={`${change.at}-${index}`}
          className='flex flex-col gap-0.5 border-b border-rule py-2 text-meta wrap-anywhere text-ink-soft'
        >
          <span>
            <span className='text-row text-ink'>{CONTROL_LABELS[change.control]}</span>{' '}
            <span>{changeValue(change)}</span>
          </span>
          <span className='text-detail text-ink-quiet'>
            {format(new Date(change.at), 'd MMM yyyy, HH:mm')} by{' '}
            {change.operator ?? 'a deleted account'}
          </span>
        </li>
      ))}
    </ul>
  );
}
