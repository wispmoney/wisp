import type {RecurringSeries} from '@wisp/contracts';

import {useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {cancelled} from '../utils/cancelling';
import {CancelAnswer, CancelledAnswers} from './cancelled-answers';

type RowActionProps = {series: RecurringSeries; asOf: string};

export function SayCancelled({series, asOf}: RowActionProps) {
  const updates = useUpdateRecurringSeries();
  return (
    <CancelAnswer change={cancelled(series, asOf)} updates={updates}>
      I cancelled this
    </CancelAnswer>
  );
}

export function PaidSinceAnswers(props: RowActionProps) {
  const updates = useUpdateRecurringSeries();
  return <CancelledAnswers {...props} updates={updates} />;
}
