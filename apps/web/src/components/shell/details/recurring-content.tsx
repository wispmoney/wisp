import {useRef, useState} from 'react';

import {type RecurringPlace, RecurringSteps} from '@/features/upcoming/components/recurring-steps';

import {type DetailsContentProps, InDetailsSlot} from './details-frame';
import {useLeftDetails} from './use-left-details';

export function RecurringContent({
  id,
  open,
  slot,
  headerRef,
  onBack,
  onOpen,
  onMoved,
  onGone,
}: DetailsContentProps) {
  const place = useRef<RecurringPlace>(undefined);
  const kept = useLeftDetails(() => ({recurring: place.current}));
  const [returned] = useState(kept.before?.recurring);
  return (
    <RecurringSteps
      asked={id}
      open={open}
      returned={returned}
      placeRef={place}
      onMoved={(key) => onMoved({kind: 'recurring', id: key})}
      onGone={onGone}
      onOpenTransaction={(next) =>
        onOpen({kind: 'transaction', id: next}, {...kept.left(), pressed: undefined})
      }
    >
      {({children, ...header}) => (
        <InDetailsSlot
          slot={slot}
          headerRef={headerRef}
          header={{...header, onBack: header.onBack ?? onBack}}
          kept={kept}
        >
          {children}
        </InDetailsSlot>
      )}
    </RecurringSteps>
  );
}
