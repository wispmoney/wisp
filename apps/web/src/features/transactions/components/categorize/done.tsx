import {type ReactNode, useEffect, useRef} from 'react';

import {Row} from '@/components/core/row';
import {UNCONFIRMED_SAVE} from '@/features/banking/api/use-correction-attempt';
import {
  formatBankTransactionCategory,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {countLabel} from '@/utils/count-label';
import {dotted} from '@/utils/dotted';

import type {CategorizeList} from '../../api/every-transaction';
import {type Place, type Walk, paymentsSkipped, whereItWent} from '../../utils/categorize-walk';
import {CategoryChoiceMark} from '../details/category-step';

const LEFT_AS: Record<CategorizeList, string> = {
  uncategorized: 'Uncategorized',
  waiting: 'Waiting',
};

const markOf = (place: Place) => (place === 'left' || place === 'unconfirmed' ? null : place);

export function Done({
  walk,
  list,
  failedRead,
  onStep,
}: {
  walk: Walk;
  list: CategorizeList;
  failedRead: ReactNode;
  onStep: (at: number) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const isFirst = walk.steps.length === 0;
  useEffect(() => {
    if (!isFirst) title.current!.focus({preventScroll: true});
  }, [isFirst]);
  const skipped = paymentsSkipped(walk);
  const rows = walk.steps
    .map((step, at) => ({at, step, places: whereItWent(walk, step)}))
    .sort(
      (a, b) => Number(Boolean(walk.answers[a.step.id])) - Number(Boolean(walk.answers[b.step.id])),
    );
  const nameOf = (place: Place) => {
    if (place === 'left') return LEFT_AS[list];
    return place === 'unconfirmed' ? UNCONFIRMED_SAVE : formatBankTransactionCategory(place);
  };
  const heading = () => {
    if (walk.unconfirmed.length > 0)
      return `${countLabel(walk.unconfirmed.length, 'transaction')} not confirmed`;
    return skipped > 0 ? `${countLabel(skipped, 'transaction')} skipped` : 'All done';
  };
  return (
    <section aria-labelledby='categorize-done' className='pt-8 wide:pt-6'>
      <h3
        ref={title}
        id='categorize-done'
        tabIndex={-1}
        className='pb-3 font-display text-heading text-ink outline-none'
      >
        {heading()}
      </h3>
      {failedRead && <div className='pb-3'>{failedRead}</div>}
      <ul aria-label='What went where'>
        {rows.map(({at, step, places}) => (
          <li key={step.id}>
            <Row
              look='wrapped'
              leading={places[0] && <CategoryChoiceMark category={markOf(places[0][0])} />}
              title={resolveBankTransactionDisplayTitle(step.payments[0])}
              detail={places
                .map(([place, count]) =>
                  step.payments.length === 1 && places.length === 1 && count === 1
                    ? nameOf(place)
                    : dotted([nameOf(place), countLabel(count, 'payment')]),
                )
                .join(', ')}
              onClick={() => onStep(at)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
