import type {BankTransaction, BankTransactionCategory} from '@wisp/contracts';
import {useState} from 'react';

import {Layer} from '@/components/core/layer';
import {useCategoryCorrection, useCategoryImpact} from '@/features/banking/api/use-category-correction';
import {useGetBankTransaction} from '@/features/banking/api/use-get-bank-transaction';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {DetailsStep, DetailsUnavailable} from './details-step';
import {NoteStep, SaveNote, SaveTags, TagsStep, TotalsStep, TransferStep} from './edit-steps';
import {CategoryStep} from './category-step';
import {HistoryStep} from './history-step';
import {ReviewStep, UpdateButton} from './review-step';
import {canUndo} from '../../utils/details';
import {UndoButton} from './undo';

export type Step =
  | 'details'
  | 'category'
  | 'review'
  | 'note'
  | 'tags'
  | 'totals'
  | 'transfer'
  | 'history';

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
  const correction = useCategoryCorrection(transactionId);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStep('details');
      setDraft(EMPTY_DRAFT);
    }
  }
  const {transaction, isError, error, refetch} = useGetBankTransaction(transactionId);
  const impact = useCategoryImpact(transactionId, step === 'review' ? draft.category : null);
  const change = (next: Partial<Draft>) => setDraft((current) => ({...current, ...next}));
  const back = (to: Step) => {
    correction.settle();
    setStep(to);
  };
  const goTo = (next: Step) => {
    if (next === 'details') setDraft(EMPTY_DRAFT);
    setStep(next);
  };

  const update = async (current: BankTransaction) => {
    if (!draft.category) return;
    const saved = await correction.save({
      category: draft.category,
      applyToTransactionIds: draft.ticked,
    });
    if (saved && current.id === transactionId) goTo('details');
  };

  const check = async (current: BankTransaction) => {
    if (!draft.category) return;
    const saved = await correction.check(draft.category);
    if (saved && current.id === transactionId) goTo('details');
  };

  const backTo = () => {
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
          onUpdate={() => void update(transaction)}
          onCheck={() => void check(transaction)}
        />
      );
    if (step === 'note')
      return <SaveNote transaction={transaction} draft={draft} onSaved={() => goTo('details')} />;
    if (step === 'tags')
      return <SaveTags transaction={transaction} draft={draft} onSaved={() => goTo('details')} />;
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
            ticked={draft.ticked}
            phase={correction.phase}
            onTick={(ticked) => change({ticked})}
          />
        );
      case 'note':
        return <NoteStep transaction={transaction} draft={draft} onChange={change} />;
      case 'tags':
        return <TagsStep transaction={transaction} draft={draft} onChange={change} />;
      case 'totals':
        return <TotalsStep transaction={transaction} onDone={() => goTo('details')} />;
      case 'transfer':
        return <TransferStep transaction={transaction} onDone={() => goTo('details')} />;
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
        step === 'details' && canUndo(correction.undo) ? (
          <UndoButton undo={correction.undo} onUndo={() => void correction.takeBack()} />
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
