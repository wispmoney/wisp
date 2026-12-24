import {useQuery} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionCategory} from '@wisp/contracts';
import {LayoutGrid} from 'lucide-react';
import {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';

import {Choice} from '@/components/core/choice';
import {KeyHint} from '@/components/core/key-hint';
import {SearchList} from '@/components/core/search-list';
import {Unfold} from '@/components/core/unfold';
import {useWide} from '@/components/core/use-wide';
import {PICKABLE_CATEGORIES} from '@/features/banking/utils/bank-transaction-category-meta';
import {
  formatBankTransactionCategory,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useIsOnline} from '@/hooks/use-connection';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useOutOfSight} from '@/hooks/use-out-of-sight';
import {cn} from '@/utils/cn';

import {merchantTransactions} from '../../api/every-transaction';
import {SAVE_FAILURES, type useCategorizeSave} from '../../hooks/use-categorize-save';
import {useWhenAndWhere} from '../../hooks/use-when-and-where';
import {type CategorizeStep, alreadyIn, totalOf} from '../../utils/categorize-steps';
import {offlineReason} from '../../utils/details';
import {CategoryChoiceMark} from '../details/category-step';
import {Payments} from './payments';
import {PaymentsButton, SlimBar, StepHeader} from './step-header';
import {paymentsLabel} from './words';

const ROWS_AT_TOP = 3;
const ROWS_IN_SIGHT = 4;

const byName = (a: BankTransactionCategory, b: BankTransactionCategory) =>
  formatBankTransactionCategory(a).localeCompare(formatBankTransactionCategory(b));

const MONEY_IN: BankTransactionCategory[] = ['INCOME', 'REFUND', 'TRANSFER_IN'];
const BY_NAME = [...PICKABLE_CATEGORIES].sort(byName);
const INCOME_FIRST = [...MONEY_IN, ...BY_NAME.filter((category) => !MONEY_IN.includes(category))];

const viewOf = (element: HTMLElement) => {
  let parent = element.parentElement!;
  while (!['auto', 'scroll'].includes(getComputedStyle(parent).overflowY))
    parent = parent.parentElement!;
  return parent;
};

export function Step({
  step,
  answer,
  ticked,
  pressed,
  save,
  takesFocus,
  onTicked,
  onChoose,
}: {
  step: CategorizeStep;
  answer: BankTransactionCategory | undefined;
  ticked: string[];
  pressed: BankTransactionCategory | null;
  save: ReturnType<typeof useCategorizeSave>;
  takesFocus: boolean;
  onTicked: (ticked: string[]) => void;
  onChoose: (category: BankTransactionCategory) => void;
}) {
  const {payments, suggestions} = step;
  const [payment] = payments;
  const title = resolveBankTransactionDisplayTitle(payment);
  const isMany = payments.length > 1;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const categories = useRef<HTMLDivElement>(null);
  const paymentsId = useId();
  const online = useIsOnline();
  const wide = useWide();
  const settings = useReportingCurrency();
  const mainCurrency = settings.data?.recalculating ? null : (settings.data?.currency ?? null);
  const whenAndWhere = useWhenAndWhere();
  const figure = useOutOfSight<HTMLParagraphElement>();

  useLayoutEffect(() => {
    viewOf(titleRef.current!).scrollTop = 0;
    if (takesFocus) titleRef.current!.focus({preventScroll: true});
  }, [takesFocus]);

  const merchant = useQuery({
    ...merchantTransactions(payment.merchantGroupId ?? ''),
    enabled: isMany && payment.merchantGroupId !== null,
  });
  const failure = useHeldFailure(merchant, merchant.data === undefined);
  const earlier = merchant.data ? alreadyIn(merchant.data, step) : [];
  const [wantsPayments, setWantsPayments] = useState(false);
  const looksUp = isMany && merchant.isPending && !failure && !merchant.isPaused;
  const showsPayments = wantsPayments && !looksUp;

  const marked = new Set(ticked);
  const changing: BankTransaction[] = [
    ...payments,
    ...earlier.flatMap(({payments: rows}) => rows),
  ].filter(({id}) => marked.has(id));
  const incoming = Number(payment.amount) > 0;
  const amount = changing.length > 0 ? totalOf(changing, mainCurrency) : null;

  const [top] = useState(() =>
    (answer && !suggestions.includes(answer) ? [answer, ...suggestions] : suggestions).slice(
      0,
      ROWS_AT_TOP,
    ),
  );
  const [isListOpen, setIsListOpen] = useState(top.length === 0);
  const chosen = pressed ?? answer ?? null;

  const reason = (() => {
    if (!online) return offlineReason('save');
    return ticked.length === 0 ? 'Tick a payment to choose a category' : null;
  })();
  const lockOf = (category: string) => {
    if (reason) return 'offline';
    if (save.isSaving || pressed) return 'saving';
    return save.isUnconfirmed && category !== save.category ? 'offline' : undefined;
  };
  const failureOf = (category: BankTransactionCategory) => ({
    text: save.category === category ? save.failure : undefined,
    room: SAVE_FAILURES,
  });
  const isSaving = (category: BankTransactionCategory) =>
    save.isSaving && save.category === category;

  const wantsSearch = useRef(false);
  const focusSearch = () =>
    categories.current!.querySelector('input')!.focus({preventScroll: true});
  const bringIntoSight = (rows: number) => {
    const box = categories.current!;
    const view = viewOf(box);
    const place = box.getBoundingClientRect().top - view.getBoundingClientRect().top;
    const slim = parseFloat(
      getComputedStyle(box.querySelector('[data-field]')!.parentElement!).top,
    );
    const missing =
      box.querySelector<HTMLElement>('[role=option]')!.offsetHeight * rows -
      (view.clientHeight - place);
    if (missing <= 0) return;
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    view.scrollBy({
      top: Math.min(missing, place - slim),
      behavior: isStill ? 'auto' : 'smooth',
    });
  };
  const wasOpen = useRef(isListOpen);
  useEffect(() => {
    if (!isListOpen || wasOpen.current) return;
    wasOpen.current = true;
    if (wantsSearch.current) focusSearch();
    else
      categories
        .current!.querySelector<HTMLElement>('[role=listbox]')!
        .focus({preventScroll: true});
    bringIntoSight(ROWS_IN_SIGHT);
  }, [isListOpen]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!wide || event.defaultPrevented || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if ((event.target as Element | null)?.closest?.('input, textarea, select')) return;
      const category = top[Number(event.key) - 1];
      if (category && !lockOf(category)) onChoose(category);
      else if (event.key === '/') {
        if (isListOpen) focusSearch();
        else {
          wantsSearch.current = true;
          setIsListOpen(true);
        }
      } else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  });

  const tick = (id: string, on: boolean) => {
    if (save.isSaving || pressed) return;
    save.forgetFailure();
    onTicked(on ? [...ticked, id] : ticked.filter((other) => other !== id));
  };
  const count = changing.length === 0 && ticked.length > 0 ? ticked.length : changing.length;
  const bankText = !payment.merchantGroupId && payment.description !== title && payment.description;

  return (
    <div className='[--above-search:var(--spacing-slim-bar)]'>
      <SlimBar
        shown={figure.isOut}
        title={title}
        amount={amount}
        incoming={incoming}
        reason={reason}
      />
      <StepHeader
        payment={payment}
        title={title}
        titleRef={titleRef}
        figureRef={figure.ref}
        amount={amount}
        incoming={incoming}
      >
        {isMany ? (
          <PaymentsButton
            open={showsPayments}
            busy={wantsPayments && looksUp}
            controls={paymentsId}
            onPress={() => setWantsPayments(!wantsPayments)}
          >
            {paymentsLabel(count)}
          </PaymentsButton>
        ) : (
          <p className='max-w-full truncate'>{whenAndWhere(payment)}</p>
        )}
        {reason ? (
          <p className='text-pretty'>{reason}</p>
        ) : (
          bankText && <p className='line-clamp-2 wrap-anywhere'>{bankText}</p>
        )}
      </StepHeader>
      {isMany && (
        <Unfold open={showsPayments} id={paymentsId}>
          <Payments
            payments={payments}
            earlier={earlier}
            failure={failure}
            ticked={marked}
            locked={save.isUnconfirmed}
            onTick={tick}
          />
        </Unfold>
      )}
      {top.length > 0 && (
        <div role='group' aria-label={suggestions.length > 0 ? 'Suggested categories' : 'Category'}>
          {top.map((category, index) => (
            <Choice
              key={category}
              checked={category === chosen}
              aria-keyshortcuts={String(index + 1)}
              mark={<CategoryChoiceMark category={category} />}
              locked={lockOf(category)}
              saves={{
                saving: isSaving(category),
                failure: failureOf(category),
                hint: <KeyHint>{index + 1}</KeyHint>,
              }}
              onClick={() => onChoose(category)}
            >
              {formatBankTransactionCategory(category)}
            </Choice>
          ))}
        </div>
      )}
      <div
        ref={categories}
        className={cn(reason && !isListOpen && 'opacity-50 transition-opacity duration-press')}
        onFocus={(event) => {
          if (event.target instanceof HTMLInputElement && matchMedia('(pointer: coarse)').matches)
            bringIntoSight(PICKABLE_CATEGORIES.length);
        }}
      >
        <SearchList
          label='Find category'
          empty='No categories found.'
          clearable
          folded={
            top.length > 0
              ? {
                  label: 'All categories',
                  icon: <LayoutGrid />,
                  hint: <KeyHint>/</KeyHint>,
                  open: isListOpen,
                  onOpen: () => setIsListOpen(true),
                }
              : undefined
          }
          items={(incoming ? INCOME_FIRST : BY_NAME).map((category) => ({
            value: category,
            label: formatBankTransactionCategory(category),
            mark: <CategoryChoiceMark category={category} />,
            onlyFound: top.includes(category),
          }))}
          value={chosen}
          saves={{
            item: save.category,
            saving: save.isSaving,
            failure: {text: save.failure, room: SAVE_FAILURES},
            locked: lockOf,
          }}
          onValueChange={(category) => onChoose(category as BankTransactionCategory)}
        />
      </div>
    </div>
  );
}
