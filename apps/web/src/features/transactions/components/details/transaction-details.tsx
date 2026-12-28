import {useRouter} from '@tanstack/react-router';
import type {BankTransaction, BankTransactionCategory} from '@wisp/contracts';
import {type ReactNode, useEffect, useRef, useState} from 'react';

import {PERIODS} from '@/components/charts/period-bar';
import {Layer, type LayerProps} from '@/components/core/layer';
import {notice} from '@/components/core/notice';
import {StepMovement} from '@/components/core/step-movement';
import {
  useCategoryCorrection,
  useCategoryImpact,
} from '@/features/banking/api/use-category-correction';
import {useGetBankTransaction} from '@/features/banking/api/use-get-bank-transaction';
import {useUpdateNote, useUpdateTransactionTags} from '@/features/banking/api/use-notes-and-tags';
import {SaveDraft} from '@/features/banking/components/transaction-draft';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {type DraftKind, noticeUnsaved} from '@/features/banking/utils/unsaved-draft';
import {MerchantDetails} from '@/features/merchants/components/merchant-details';
import type {MerchantInterval} from '@/features/merchants/utils/merchant-periods';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {isReportedElsewhere} from '@/utils/api';
import {opensNewTab} from '@/utils/opens-new-tab';

import {canUndo, categoryReason, correctionFailure, undoMessage} from '../../utils/details';
import {CategoryStep} from './category-step';
import {DetailsStep, DetailsUnavailable, type SeriesInView} from './details-step';
import {NoteStep, TagsStep} from './edit-steps';
import {ReviewStep, UpdateButton} from './review-step';
import {TotalsStep} from './totals-step';
import {UndoButton} from './undo';

export type Step = 'details' | 'category' | 'review' | 'note' | 'tags' | 'totals' | 'merchant';

const TITLES: Record<Step, string> = {
  details: 'Transaction',
  category: 'Category',
  review: 'Review changes',
  note: 'Note',
  tags: 'Tags',
  totals: 'In totals',
  merchant: 'Merchant',
};

const PLACES: Record<Step, number> = {
  details: 0,
  category: 1,
  review: 2,
  note: 1,
  tags: 1,
  totals: 1,
  merchant: 1,
};

export type Draft = {
  category: BankTransactionCategory | null;
  ticked: string[];
  note: string | null;
  tags: string[] | null;
  sent: Partial<Record<DraftKind, 'sent' | 'failed' | 'changed'>>;
};

export type DraftChange = Partial<Draft> | ((current: Draft) => Partial<Draft>);

const EMPTY_DRAFT: Draft = {category: null, ticked: [], note: null, tags: null, sent: {}};

const onlySent = ({note, tags, sent}: Draft): Draft => ({
  ...EMPTY_DRAFT,
  note: sent.note ? note : null,
  tags: sent.tags ? tags : null,
  sent,
});

type TransactionDetailsProps = {
  transactionId: string | undefined;
  panel: HTMLElement | null;
  opener: () => HTMLElement | null;
  onClose: () => void;
  onOpenTransaction: (id: string) => void;
};

export type DetailsLayer = Pick<LayerProps, 'title' | 'onBack' | 'action' | 'footer' | 'children'>;

type TransactionStepsProps = {
  transactionId: string;
  open: boolean;
  seriesInView?: SeriesInView;
  onOpenTransaction: (id: string) => void;
  children: (layer: DetailsLayer) => ReactNode;
};

const isFirstPage = ({state}: ReturnType<typeof useRouter>) => !state.resolvedLocation;

export function TransactionDetails({
  transactionId,
  onOpenTransaction,
  ...layer
}: TransactionDetailsProps) {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const router = useRouter();
  const open = Boolean(transactionId);
  const [shown, setShown] = useState({
    id: transactionId,
    open,
    alreadyOpen: isFirstPage(router),
  });
  const id = transactionId ?? shown.id;
  if (id !== shown.id || open !== shown.open) setShown({id, open, alreadyOpen: shown.open});
  if (!shown.id) return null;
  return (
    <TransactionSteps
      key={`${currentAccount?.id}:${shown.id}`}
      transactionId={shown.id}
      open={open}
      onOpenTransaction={onOpenTransaction}
    >
      {(steps) => <Layer {...layer} {...steps} open={open} alreadyOpen={shown.alreadyOpen} />}
    </TransactionSteps>
  );
}

export function TransactionSteps({
  transactionId,
  open,
  seriesInView,
  onOpenTransaction,
  children,
}: TransactionStepsProps) {
  const [step, setStep] = useState<Step>('details');
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [wasOpen, setWasOpen] = useState(open);
  const [visit, setVisit] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [table, setTable] = useState<MerchantInterval>();
  const [reasons, setReasons] = useState<string[]>([]);
  const correction = useCategoryCorrection(transactionId);
  const saving = correction.phase === 'saving' || correction.phase === 'checking';
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && !saving) {
      setVisit((current) => current + 1);
      setStep('details');
      setDraft(EMPTY_DRAFT);
      setHint(null);
      setTable(undefined);
      setReasons([]);
      correction.reset();
    }
  }
  const {transaction, ...reading} = useGetBankTransaction(transactionId);
  const reason = transaction && categoryReason(transaction);
  if (reason && !reasons.includes(reason)) setReasons([...reasons, reason]);
  const unavailable = useHeldFailure({...reading, data: transaction});
  const impact = useCategoryImpact(transactionId, step === 'review' ? draft.category : null);
  const change = (next: DraftChange) =>
    setDraft((current) => ({...current, ...(typeof next === 'function' ? next(current) : next)}));
  const back = (to: Step) => {
    correction.leaveReview();
    setStep(to);
  };
  const goTo = (next: Step) => {
    if (next === 'details') setDraft(onlySent);
    else if (next !== 'totals') setHint(null);
    setTable(undefined);
    setVisit((current) => current + 1);
    setStep(next);
  };
  const latest = useRef({visit, step, draft, open});
  useEffect(() => {
    latest.current = {visit, step, draft, open};
    return () => {
      latest.current = {...latest.current, open: false};
    };
  }, [visit, step, draft, open]);
  const isShown = (from: number) => latest.current.open && latest.current.visit === from;
  const finish = (from: number) => {
    if (latest.current.visit === from) goTo('details');
  };
  const changeIn = (from: number) => (next: DraftChange) => {
    if (latest.current.visit === from) change(next);
  };

  const {updateNote} = useUpdateNote();
  const {updateTransactionTags} = useUpdateTransactionTags();
  const saveDraft = async (kind: DraftKind, current: BankTransaction) => {
    const {note, tags} = draft;
    const mark = (state: 'sent' | 'failed') =>
      setDraft((now) => (now[kind] === null ? now : {...now, sent: {...now.sent, [kind]: state}}));
    mark('sent');
    try {
      if (kind === 'note') await updateNote({id: transactionId, note: note?.trim() || null});
      else await updateTransactionTags({id: transactionId, tagIds: tags ?? []});
    } catch (error) {
      if (isReportedElsewhere(error)) return;
      mark('failed');
      const now = latest.current;
      const isKept = now.open && now.draft[kind] !== null;
      if (!isKept || now.step !== kind) noticeUnsaved(kind, current, {isKept});
      return;
    }
    const unchanged = latest.current.draft[kind] === draft[kind];
    setDraft((now) => ({
      ...now,
      [kind]: now[kind] === draft[kind] ? null : now[kind],
      sent: {...now.sent, [kind]: undefined},
    }));
    if (unchanged && latest.current.visit === visit) goTo('details');
  };

  const finishCorrection = async (
    current: BankTransaction,
    sent: ReturnType<typeof correction.check>,
  ) => {
    const outcome = await sent;
    if (!outcome || outcome === 'reported') return;
    if (outcome === 'saved') return goTo('details');
    if (!latest.current.open)
      notice.failure(correctionFailure(outcome)!, {
        description: resolveBankTransactionDisplayTitle(current),
      });
  };

  const takeBack = async (current: BankTransaction) => {
    const outcome = await correction.takeBack();
    const message = outcome && undoMessage(outcome);
    if (!message || latest.current.open) return;
    const about = {description: resolveBankTransactionDisplayTitle(current)};
    if (outcome.kind === 'done') notice(message, about);
    else notice.failure(message, about);
  };

  const backTo = () => {
    if (saving) return;
    if (table) return setTable(undefined);
    if (step === 'review') return back('category');
    change(step === 'category' ? {category: null, ticked: []} : {});
    goTo('details');
  };
  const onBack = step === 'details' ? seriesInView?.onBack : backTo;

  const footer = (() => {
    if (!transaction) return undefined;
    if (step === 'review' && (impact.data || impact.isPaused))
      return (
        <UpdateButton
          count={1 + draft.ticked.length}
          phase={correction.phase}
          onUpdate={() =>
            void finishCorrection(
              transaction,
              correction.save({category: draft.category!, applyToTransactionIds: draft.ticked}),
            )
          }
          onCheck={() => void finishCorrection(transaction, correction.check())}
        />
      );
    if (step === 'note' || step === 'tags')
      return (
        <SaveDraft
          kind={step}
          transactionId={transactionId}
          changed={draft[step] !== null}
          failed={draft.sent[step] === 'failed'}
          onSave={() => void saveDraft(step, transaction)}
        />
      );
    return undefined;
  })();

  const body = () => {
    if (!transaction)
      return <DetailsUnavailable failure={unavailable} isRecurring={seriesInView !== undefined} />;
    switch (step) {
      case 'details':
        return (
          <DetailsStep
            transaction={transaction}
            correction={correction}
            hint={hint}
            reasons={reasons}
            onStep={(next) => goTo(next)}
            onOpenTransaction={onOpenTransaction}
            seriesInView={seriesInView}
          />
        );
      case 'category':
        return (
          <CategoryStep
            current={transaction.category}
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
            onDone={() => finish(visit)}
            onHint={(text) => latest.current.open && setHint(text)}
          />
        );
      case 'merchant':
        return (
          <MerchantDetails
            id={transaction.merchantGroupId!}
            isTable={table !== undefined}
            onTable={setTable}
            currentTransactionId={transactionId}
            onPressTransaction={(id, event) => {
              if (opensNewTab(event)) return;
              event.preventDefault();
              if (id === transactionId) goTo('details');
              else onOpenTransaction(id);
            }}
          />
        );
    }
  };

  return children({
    title: table ? PERIODS[table].title : TITLES[step],
    onBack,
    action:
      transaction && step === 'details' && canUndo(correction.undo) ? (
        <UndoButton undo={correction.undo} onUndo={() => void takeBack(transaction)} />
      ) : undefined,
    footer,
    children: (
      <div data-testid='transaction-details'>
        <StepMovement
          step={step}
          place={PLACES[step]}
          placesItself={step === 'category'}
          className='relative flex flex-col'
        >
          {body()}
        </StepMovement>
      </div>
    ),
  });
}
