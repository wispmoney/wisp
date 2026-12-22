import type {BankTransaction, BankTransactionCategory} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {
  useCategoryCorrection,
  useCategoryImpact,
} from '@/features/banking/api/use-category-correction';
import {useGetBankTransaction} from '@/features/banking/api/use-get-bank-transaction';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {canUndo, correctionFailure, undoMessage} from '../../utils/details';
import {toastFailure, toastOutcome} from '../../utils/toast-outcome';
import {CategoryStep} from './category-step';
import {DetailsStep, DetailsUnavailable} from './details-step';
import {NoteStep, SaveNote, SaveTags, TagsStep, TotalsStep, TransferStep} from './edit-steps';
import {HistoryStep} from './history-step';
import {ReviewStep, UpdateButton} from './review-step';
import {UndoButton} from './undo';
import {useMonthSpending} from './use-month-spending';

export type Step =
  'details' | 'category' | 'review' | 'note' | 'tags' | 'totals' | 'transfer' | 'history';

const TITLES: Record<Step, string> = {
  details: 'Transaction',
  category: 'Category',
  review: 'Review changes',
  note: 'Note',
  tags: 'Tags',
  totals: 'In totals',
  transfer: 'Own transfer',
  history: 'Merchant history',
};

export type Draft = {
  category: BankTransactionCategory | null;
  ticked: string[];
  note: string | null;
  tags: string[] | null;
};

export type DraftChange = Partial<Draft> | ((current: Draft) => Partial<Draft>);

const EMPTY_DRAFT: Draft = {category: null, ticked: [], note: null, tags: null};

type TransactionDetailsProps = {
  transactionId: string | undefined;
  panel: HTMLElement | null;
  opener: () => HTMLElement | null;
  onClose: () => void;
  onOpenTransaction: (id: string) => void;
};

export function TransactionDetails(props: TransactionDetailsProps) {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const [shownId, setShownId] = useState(props.transactionId);
  if (props.transactionId && props.transactionId !== shownId) setShownId(props.transactionId);
  if (!shownId) return null;
  return (
    <DetailsSession
      key={`${currentAccount?.id}:${shownId}`}
      {...props}
      transactionId={shownId}
      open={Boolean(props.transactionId)}
    />
  );
}

function DetailsSession({
  transactionId,
  open,
  panel,
  opener,
  onClose,
  onOpenTransaction,
}: Omit<TransactionDetailsProps, 'transactionId'> & {transactionId: string; open: boolean}) {
  const [step, setStep] = useState<Step>('details');
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [wasOpen, setWasOpen] = useState(open);
  const [visit, setVisit] = useState(0);
  const correction = useCategoryCorrection(transactionId);
  const saving = correction.phase === 'saving' || correction.phase === 'checking';
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && !saving) {
      setVisit((current) => current + 1);
      setStep('details');
      setDraft(EMPTY_DRAFT);
      correction.reset();
    }
  }
  const {transaction, isError, error, refetch} = useGetBankTransaction(transactionId);
  const impact = useCategoryImpact(transactionId, step === 'review' ? draft.category : null);
  const spending = useMonthSpending(transaction, step === 'review');
  const change = (next: DraftChange) =>
    setDraft((current) => ({...current, ...(typeof next === 'function' ? next(current) : next)}));
  const back = (to: Step) => {
    correction.settle();
    setStep(to);
  };
  const goTo = (next: Step) => {
    if (next === 'details') setDraft(EMPTY_DRAFT);
    setVisit((current) => current + 1);
    setStep(next);
  };
  const latest = useRef({visit, draft, open});
  useEffect(() => {
    latest.current = {visit, draft, open};
    return () => {
      latest.current = {...latest.current, open: false};
    };
  }, [visit, draft, open]);
  const isShown = (from: number) => latest.current.open && latest.current.visit === from;
  const finish = (from: number, saved: Draft) => {
    if (latest.current.visit === from && latest.current.draft === saved) goTo('details');
  };
  const changeIn = (from: number) => (next: DraftChange) => {
    if (latest.current.visit === from) change(next);
  };

  const correct = async (current: BankTransaction, send: 'save' | 'check') => {
    if (!draft.category) return;
    const outcome = await correction[send]({
      category: draft.category,
      applyToTransactionIds: draft.ticked,
    });
    if (outcome === 'saved') return goTo('details');
    if (outcome !== 'reported' && !latest.current.open)
      toastFailure(current, correctionFailure(outcome)!);
  };

  const takeBack = async (current: BankTransaction) => {
    const outcome = await correction.takeBack();
    const message = outcome && undoMessage(outcome);
    if (!message || latest.current.open) return;
    if (outcome.kind === 'done') toastOutcome(current, message);
    else toastFailure(current, message);
  };

  const backTo = () => {
    if (saving) return;
    if (step === 'review') return back('category');
    change(step === 'category' ? {category: null, ticked: []} : {});
    goTo('details');
  };
  const onBack = step === 'details' ? undefined : backTo;

  const footer = (() => {
    if (!transaction) return undefined;
    if (step === 'review' && impact.data)
      return (
        <UpdateButton
          count={1 + draft.ticked.length}
          phase={correction.phase}
          onUpdate={() => void correct(transaction, 'save')}
          onCheck={() => void correct(transaction, 'check')}
        />
      );
    if (step === 'note')
      return (
        <SaveNote
          transaction={transaction}
          draft={draft}
          isShown={() => isShown(visit)}
          onSaved={(saved) => finish(visit, saved)}
        />
      );
    if (step === 'tags')
      return (
        <SaveTags
          transaction={transaction}
          draft={draft}
          isShown={() => isShown(visit)}
          onSaved={(saved) => finish(visit, saved)}
        />
      );
    return undefined;
  })();

  const body = () => {
    if (!transaction)
      return <DetailsUnavailable failed={isError} error={error} onRetry={() => void refetch()} />;
    switch (step) {
      case 'details':
        return (
          <DetailsStep
            transaction={transaction}
            correction={correction}
            onStep={(next) => goTo(next)}
            onOpenTransaction={onOpenTransaction}
          />
        );
      case 'category':
        return (
          <CategoryStep
            transaction={transaction}
            onChoose={(category) => {
              change({category, ticked: []});
              setStep('review');
            }}
          />
        );
      case 'review':
        return (
          <ReviewStep
            transaction={transaction}
            category={draft.category!}
            impact={impact}
            spending={spending}
            ticked={draft.ticked}
            phase={correction.phase}
            onTick={(ticked) => change({ticked})}
          />
        );
      case 'note':
        return <NoteStep transaction={transaction} draft={draft} onChange={change} />;
      case 'tags':
        return (
          <TagsStep
            key={visit}
            transaction={transaction}
            draft={draft}
            isShown={() => isShown(visit)}
            onChange={changeIn(visit)}
          />
        );
      case 'totals':
        return (
          <TotalsStep
            transaction={transaction}
            isShown={() => isShown(visit)}
            onDone={() => finish(visit, draft)}
          />
        );
      case 'transfer':
        return (
          <TransferStep
            transaction={transaction}
            isShown={() => isShown(visit)}
            onDone={() => finish(visit, draft)}
          />
        );
      case 'history':
        return <HistoryStep transaction={transaction} onOpen={onOpenTransaction} />;
    }
  };

  return (
    <Layer
      open={open}
      title={TITLES[step]}
      opener={opener}
      panel={panel}
      onClose={onClose}
      onBack={onBack}
      action={
        transaction && step === 'details' && canUndo(correction.undo) ? (
          <UndoButton undo={correction.undo} onUndo={() => void takeBack(transaction)} />
        ) : undefined
      }
      footer={footer}
    >
      <div data-testid='transaction-details' className='flex flex-col'>
        {body()}
      </div>
    </Layer>
  );
}
