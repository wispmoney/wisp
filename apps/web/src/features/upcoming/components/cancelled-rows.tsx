import type {RecurringSeries} from '@wisp/contracts';

import {useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {cancel} from '../utils/series-change';
import {Answers, CancelAnswer, CancelledAnswers} from './cancelled-answers';

export function SayCancelled({series, asOf}: {series: RecurringSeries; asOf: string}) {
  const updates = useUpdateRecurringSeries(series);
  return (
    <Answers>
      <CancelAnswer change={cancel(series, asOf)} updates={updates}>
        I cancelled this
      </CancelAnswer>
    </Answers>
  );
}

export function PaidSinceAnswers({series}: {series: RecurringSeries}) {
  const updates = useUpdateRecurringSeries(series);
  return <CancelledAnswers series={series} updates={updates} />;
}
