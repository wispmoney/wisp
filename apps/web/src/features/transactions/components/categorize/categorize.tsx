import {useQuery} from '@tanstack/react-query';
import {useRouter} from '@tanstack/react-router';
import type {BankTransactionCategory} from '@wisp/contracts';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {useEffect, useEffectEvent, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {ChoiceBones} from '@/components/core/choice';
import {FailedLoad} from '@/components/core/failed-load';
import {KeyHint} from '@/components/core/key-hint';
import {Layer} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import {useWide} from '@/components/core/use-wide';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';

import {type CategorizeList, transactionsToCategorize} from '../../api/every-transaction';
import {type Filing, useCategorizeSave} from '../../hooks/use-categorize-save';
import {stepsOf} from '../../utils/categorize-steps';
import {
  type Walk,
  add,
  answer,
  back,
  isDecided,
  pass,
  paymentsIn,
  paymentsLeft,
  startWalk,
} from '../../utils/categorize-walk';
import {Done} from './done';
import {Step} from './step';
import {StepHeaderBones} from './step-header';
import {paymentsLabel} from './words';

const TICK_SHOWN_MS = 320;
const DOUBLE_PRESS_MS = 250;
const BONES = 5;
const LOADING = 'Loading transactions to categorize';

type CategorizeProps = {
  open: boolean;
  list: CategorizeList;
  opener: () => HTMLElement | null;
  onClose: () => void;
};

const isFirstPage = ({state}: ReturnType<typeof useRouter>) => !state.resolvedLocation;

export function Categorize(props: CategorizeProps) {
  const {open} = props;
  const accountId = useCurrentAccountId();
  const router = useRouter();
  const [visit, setVisit] = useState({
    open,
    list: props.list,
    run: open ? 1 : 0,
    alreadyOpen: open && isFirstPage(router),
  });
  if (open !== visit.open)
    setVisit(
      open ? {open, list: props.list, run: visit.run + 1, alreadyOpen: false} : {...visit, open},
    );
  if (visit.run === 0) return null;
  return (
    <CategorizeVisit
      key={`${accountId}:${visit.run}`}
      {...props}
      list={visit.list}
      alreadyOpen={visit.alreadyOpen}
    />
  );
}

const sameTicks = (one: string[], other: string[]) =>
  one.length === other.length && one.every((id) => other.includes(id));

function CategorizeVisit({
  open,
  alreadyOpen,
  list,
  opener,
  onClose,
}: CategorizeProps & {alreadyOpen: boolean}) {
  const first = useQuery({...transactionsToCategorize(list, 'first'), enabled: open});
  const [walk, setWalk] = useState<Walk | null>(null);
  if (first.data && !walk) setWalk(startWalk(stepsOf(first.data)));
  const atEnd = walk !== null && walk.at >= walk.steps.length;
  const last = useQuery({
    ...transactionsToCategorize(list, 'last'),
    enabled: open && atEnd && walk.steps.length > 0,
  });
  const [hasLast, setHasLast] = useState(false);
  if (last.data && atEnd && !hasLast) {
    setHasLast(true);
    const known = new Set(walk.steps.flatMap(({payments}) => payments.map(({id}) => id)));
    setWalk(add(walk, stepsOf(last.data.filter(({id}) => !known.has(id)))));
  }
  const reading = walk ? last : first;
  const failure = useHeldFailure(reading, reading.data === undefined, walk ? 'last' : 'first');
  const isPaused = reading.data === undefined && reading.isPaused;
  const shownFailure: Failure | undefined =
    failure ?? (isPaused ? {error: null, retry: reading.refetch} : undefined);

  const left = walk ? paymentsLeft(walk) : 0;
  const all = walk ? paymentsIn(walk) : 0;
  const step = walk?.steps[walk.at];
  const given = step && walk?.answers[step.id];

  const [ticks, setTicks] = useState<Record<string, string[]>>({});
  const ticked = step && (ticks[step.id] ?? given?.ticked ?? step.payments.map(({id}) => id));
  const [held, setHeld] = useState<Filing | null>(null);
  const save = useCategorizeSave(setHeld);
  const movedAt = useRef(0);
  const [hasMoved, setHasMoved] = useState(false);
  const move = (next: Walk) => {
    movedAt.current = performance.now();
    save.leave();
    setHasMoved(true);
    setHeld(null);
    setTicks({});
    setWalk(next);
  };
  const isBusy = save.isSaving || held !== null;
  const isReady = () => !isBusy && performance.now() - movedAt.current > DOUBLE_PRESS_MS;
  const goOn = useEffectEvent(({category, transactionIds}: Filing) =>
    move(answer(walk!, category, transactionIds)),
  );
  useEffect(() => {
    if (!held) return;
    const timer = window.setTimeout(() => goOn(held), TICK_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [held]);

  const skip = () => {
    if (walk && step && isReady()) move(pass(walk));
  };
  const previous = () => {
    if (walk && step && walk.at > 0 && isReady()) move(back(walk));
  };
  const choose = (category: BankTransactionCategory) => {
    if (!walk || !ticked?.length || !isReady()) return;
    if (save.isUnconfirmed) return save.sendAgain();
    if (given?.category === category && sameTicks(given.ticked, ticked)) return move(pass(walk));
    save.save({category, transactionIds: ticked});
  };

  const wide = useWide();
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || !step) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if ((event.target as Element | null)?.closest?.('input, textarea, select')) return;
    if (event.key === 'ArrowLeft') previous();
    else if (event.key === 'ArrowRight') skip();
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    if (!open || !wide) return;
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [open, wide]);

  const isDone = walk !== null && !step && (walk.steps.length === 0 || last.data !== undefined);
  const screen = () => {
    if (walk && step && ticked)
      return (
        <Step
          step={step}
          answer={given?.category}
          ticked={ticked}
          pressed={held?.category ?? null}
          save={save}
          takesFocus={hasMoved}
          onTicked={(next) => setTicks({[step.id]: next})}
          onChoose={choose}
        />
      );
    if (isDone) return <Done walk={walk} list={list} onStep={(at) => move({...walk, at})} />;
    if (shownFailure)
      return (
        <FailedLoad
          size='page'
          titleAs='h3'
          showsCode
          title="Couldn't load the transactions to categorize"
          failure={shownFailure}
        />
      );
    return (
      <>
        <StepHeaderBones />
        <ChoiceBones label={LOADING} count={BONES} />
      </>
    );
  };
  const status = () => {
    if (save.isSaving) return 'Saving…';
    if (!step || !ticked) return '';
    const name = resolveBankTransactionDisplayTitle(step.payments[0]);
    const extra = ticked.length > step.payments.length ? ticked.length : step.payments.length;
    return `${paymentsLabel(left)} left. ${name}, ${ticked.length} of ${paymentsLabel(extra)} ticked.`;
  };
  const footer = () => {
    if (isDone) return <Button onClick={onClose}>Back to Transactions</Button>;
    return (
      <>
        <Button
          variant='text'
          icon={<ChevronLeft />}
          trailingIcon={<KeyHint>←</KeyHint>}
          aria-keyshortcuts='ArrowLeft'
          disabled={!step || walk?.at === 0}
          aria-disabled={isBusy || undefined}
          onClick={previous}
        >
          Previous
        </Button>
        <Button
          variant='text'
          className='ml-auto'
          icon={<KeyHint>→</KeyHint>}
          trailingIcon={<ChevronRight />}
          aria-keyshortcuts='ArrowRight'
          disabled={!step}
          aria-disabled={isBusy || undefined}
          onClick={skip}
        >
          {walk && step && isDecided(walk, step) ? 'Next' : 'Skip for now'}
        </Button>
      </>
    );
  };
  return (
    <Layer
      open={open}
      alreadyOpen={alreadyOpen}
      tall
      title='Categorize'
      opener={opener}
      onClose={onClose}
      progress={all > 0 ? 1 - left / all : 0}
      action={
        left > 0 && (
          <span className='max-w-count-room text-detail text-ink-quiet tabular-nums'>
            {left.toLocaleString()}
            <span className='sr-only'> {left === 1 ? 'payment' : 'payments'}</span> left
          </span>
        )
      }
      footer={footer()}
    >
      <div>
        <p role='status' className='sr-only'>
          {status()}
        </p>
        <p role='alert' className='sr-only'>
          {save.failure}
        </p>
        <StepMovement step={step?.id ?? (walk ? 'end' : 'start')}>{screen()}</StepMovement>
      </div>
    </Layer>
  );
}
