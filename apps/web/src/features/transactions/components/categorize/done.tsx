import type {BankTransactionCategory} from '@wisp/contracts';
import {useEffect, useRef} from 'react';

import {Row} from '@/components/core/row';
import {
  formatBankTransactionCategory,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';

import type {CategorizeList} from '../../api/every-transaction';
import {type Walk, paymentsSkipped, whereItWent} from '../../utils/categorize-walk';
import {CategoryChoiceMark} from '../details/category-step';
import {paymentsLabel} from './words';

const LEFT_AS: Record<CategorizeList, string> = {
  uncategorized: 'Uncategorized',
  waiting: 'Waiting',
};

export function Done({
  walk,
  list,
  onStep,
}: {
  walk: Walk;
  list: CategorizeList;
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
  const nameOf = (category: BankTransactionCategory | null) =>
    category ? formatBankTransactionCategory(category) : LEFT_AS[list];
  return (
    <section aria-labelledby='categorize-done' className='pt-8 wide:pt-6'>
      <h3
        ref={title}
        id='categorize-done'
        tabIndex={-1}
        className='pb-3 font-display text-heading text-ink outline-none'
      >
        {skipped > 0 ? `${paymentsLabel(skipped)} skipped` : 'All done'}
      </h3>
      <ul aria-label='What went where'>
        {rows.map(({at, step, places}) => (
          <li key={step.id}>
            <Row
              look='wrapped'
              leading={<CategoryChoiceMark category={places[0][0]} />}
              title={resolveBankTransactionDisplayTitle(step.payments[0])}
              detail={places
                .map(([category, count]) =>
                  step.payments.length === 1 && places.length === 1 && count === 1
                    ? nameOf(category)
                    : `${nameOf(category)} · ${paymentsLabel(count)}`,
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
