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
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {useIsOnline} from '@/hooks/use-connection';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useOutOfSight} from '@/hooks/use-out-of-sight';
import {scrollerOf} from '@/utils/scroller-of';

import {merchantTransactions} from '../../api/every-transaction';
import {saveFailureRoom, type useCategorizeSave} from '../../hooks/use-categorize-save';
import {useWhenAndWhere} from '../../hooks/use-when-and-where';
import {type CategorizeStep, alreadyIn, totalOf, withAmountsIn} from '../../utils/categorize-steps';
import {offlineReason} from '../../utils/details';
import {isShortcut} from '../../utils/shortcut';
import {CategoryChoiceMark} from '../details/category-step';
import {Payments} from './payments';
import {PaymentsButton, SlimBar, StepHeader} from './step-header';

const ROWS_AT_TOP = 3;
const ROWS_IN_SIGHT = 4;

const byName = (a: BankTransactionCategory, b: BankTransactionCategory) =>
  formatBankTransactionCategory(a).localeCompare(formatBankTransactionCategory(b));

const MONEY_IN: BankTransactionCategory[] = ['INCOME', 'REFUND', 'TRANSFER_IN'];
const BY_NAME = [...PICKABLE_CATEGORIES].sort(byName);
const INCOME_FIRST = [...MONEY_IN, ...BY_NAME.filter((category) => !MONEY_IN.includes(category))];

export function Step({
  step,
  visitId,
  mainCurrency,
  answer,
  ticked,
  pressed,
  save,
  takesFocus,
  onTicked,
  onChoose,
}: {
  step: CategorizeStep;
  visitId: string;
  mainCurrency: string | null;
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
  const whenAndWhere = useWhenAndWhere();
  const figure = useOutOfSight<HTMLParagraphElement>();

  useLayoutEffect(() => {
    const view = scrollerOf(titleRef.current!)!;
    const toTop = () => {
      view.scrollTop = 0;
    };
    toTop();
    // Chromium: adds the rest of a running smooth scroll in the next frame, after a reset.
    const frame = requestAnimationFrame(toTop);
    if (takesFocus) titleRef.current!.focus({preventScroll: true});
    return () => cancelAnimationFrame(frame);
  }, [takesFocus]);

  const merchant = useQuery({
    ...merchantTransactions(visitId, payment.merchantGroupId ?? ''),
    enabled: isMany && payment.merchantGroupId !== null,
  });
  const failure = useHeldFailure(merchant, merchant.data === undefined);
  const earlier = merchant.data ? alreadyIn(merchant.data, step) : [];
  const [wantsPayments, setWantsPayments] = useState(false);
  const looksUp = isMany && merchant.isPending && !failure && !merchant.isPaused;
  const showsPayments = wantsPayments && !looksUp;

  const marked = new Set(ticked);
  const changing: BankTransaction[] = [
    ...withAmountsIn(mainCurrency, step, merchant.data),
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
    return ticked.length === 0 ? 'Tick a payment first' : null;
  })();
  const lockOf = (category: string) => {
    if (reason) return 'off';
    if (save.isSaving || pressed) return 'saving';
    return save.isUnconfirmed && category !== save.category ? 'off' : undefined;
  };
  const isListOff = reason !== null || save.isUnconfirmed;
  const failureRoom = saveFailureRoom(
    earlier.reduce((count, {payments: rows}) => count + rows.length, payments.length),
  );
  const failureOf = (category: BankTransactionCategory) => ({
    text: save.category === category ? save.failure : undefined,
    room: failureRoom,
  });
  const isSaving = (category: BankTransactionCategory) =>
    save.isSaving && save.category === category;

  const wantsSearch = useRef(false);
  const focusSearch = () =>
    categories.current!.querySelector('input')!.focus({preventScroll: true});
  const bringIntoSight = (rows: number) => {
    const box = categories.current!;
    const view = scrollerOf(box)!;
    const place = box.getBoundingClientRect().top - view.getBoundingClientRect().top;
    const slim = parseFloat(
      getComputedStyle(box.querySelector('[data-field]')!.parentElement!).top,
    );
    const row = box.querySelector<HTMLElement>('[role=option]');
    const missing = (row?.offsetHeight ?? 0) * rows - (view.clientHeight - place);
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
      if (!wide || !isShortcut(event)) return;
      const category = top[Number(event.key) - 1];
      if (category && !lockOf(category)) onChoose(category);
      else if (event.key === '/') {
        if (isListOpen) focusSearch();
        else if (!isListOff) {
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
            {countLabel(count, 'payment')}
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
                  off: isListOff,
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
            failure: {text: save.failure, room: failureRoom},
            locked: lockOf,
          }}
          onValueChange={(category) => onChoose(category as BankTransactionCategory)}
        />
      </div>
    </div>
  );
}
