import {type AiAllowance as Allowance, DEMO_ERROR_MESSAGES} from '@wisp/contracts';
import {useState} from 'react';

import {InlineLink} from '@/components/core/button';
import {FailedLineRoom, FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {Switch, SwitchRoom} from '@/components/core/switch';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useIsOnline} from '@/hooks/use-connection';
import {useCurrentAccount, useLockedInDemo} from '@/hooks/use-current-account';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {offlineReason} from '@/utils/offline-reason';

import {useAiAllowance} from '../api/use-ai-allowance';
import {SETTING_SAVE_FAILED, useUpdateAiCategorization} from '../api/use-patch-account';

const LABEL = 'Categorize with AI';
const ON = 'The AI chooses a category for new transactions.';
const OFF = 'Off. New transactions stay uncategorized until you choose their category.';

const allowanceText = ({
  left,
  max,
  dailyRefill,
}: Pick<Allowance, 'left' | 'max' | 'dailyRefill'>) => {
  const more = `The AI can categorize ${left.toLocaleString()} more.`;
  const refill = dailyRefill.toLocaleString();
  if (left >= max) return `${more} Once you use some, ${refill} are added every day.`;
  return `${more} Every day ${refill} are added, up to ${max.toLocaleString()}.`;
};
const USUAL_ALLOWANCE = {left: 19_999, max: 20_000, dailyRefill: 100};
const usedAndFull = (allowance: typeof USUAL_ALLOWANCE) => [
  allowanceText({...allowance, left: allowance.max - 1}),
  allowanceText({...allowance, left: allowance.max}),
];
const USUAL_WAITING = 19_999;

export function AiCategorizationSetting() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const {updateAiCategorization, isPending} = useUpdateAiCategorization();
  const online = useIsOnline();
  const isLocked = useLockedInDemo('PATCH /accounts/me', {aiCategorizationEnabled: true});
  const failure = useFailureInPlace(SETTING_SAVE_FAILED);
  const [asked, setAsked] = useState<boolean>();
  const saved = currentAccount?.aiCategorizationEnabled !== false;
  const on = asked ?? saved;

  const whyOff = () => {
    if (isLocked) return DEMO_ERROR_MESSAGES.needs_real_account;
    return online || isPending ? undefined : offlineReason('save');
  };

  const save = async (next: boolean) => {
    const report = failure.attempt();
    setAsked(next);
    try {
      await updateAiCategorization(next);
    } catch (error) {
      report(error);
    } finally {
      setAsked(undefined);
    }
  };

  return (
    <HoldRoom
      room={[
        <div key='on'>
          <SwitchRoom label={LABEL} detail={ON} />
          <AllowanceRoom />
        </div>,
        <SwitchRoom key='off' label={LABEL} detail={OFF} />,
      ]}
    >
      <Switch
        label={LABEL}
        detail={saved ? ON : OFF}
        checked={on}
        saving={isPending}
        whyOff={whyOff()}
        failure={failure.inPlace}
        onCheckedChange={(next) => void save(next)}
      />
      {saved && <AiAllowance />}
    </HoldRoom>
  );
}

const LOAD_FAILED = "Couldn't load your AI allowance";

const waitingText = (count: number) => `${count.toLocaleString()}\u00a0waiting`;

const FAILED_LINE = 'flex flex-wrap gap-x-3';

const Room = ({words}: {words: string}) => (
  <span data-words={words} className='after:content-[attr(data-words)]' />
);

const ALLOWANCE = 'pb-3.5 font-text text-detail text-pretty text-ink-quiet';

const useWaiting = () => useGetBankTransactionReviewCounts().reviewCounts?.waiting ?? 0;

function AllowanceRoom() {
  const {data = USUAL_ALLOWANCE} = useAiAllowance();
  const waiting = waitingText(Math.max(useWaiting(), USUAL_WAITING));
  return (
    <div className={cn('grid *:col-start-1 *:row-start-1', ALLOWANCE)}>
      {[USUAL_ALLOWANCE, data].flatMap(usedAndFull).map((words, index) => (
        <Room key={index} words={`${words} ${waiting}`} />
      ))}
      <div className={FAILED_LINE}>
        <FailedLineRoom title={LOAD_FAILED} />
        <Room words={waiting} />
      </div>
    </div>
  );
}

function AiAllowance() {
  const allowance = useAiAllowance();
  const failure = useHeldFailure(allowance);
  const waiting = useWaiting();
  const {data} = allowance;
  const words = data ? allowanceText(data) : <WordBone words={allowanceText(USUAL_ALLOWANCE)} />;
  const waitingLink = waiting > 0 && (
    <InlineLink to='/transactions' search={{waiting: true}}>
      {waitingText(waiting)}
    </InlineLink>
  );
  return (
    <div className={ALLOWANCE}>
      {failure ? (
        <div className={FAILED_LINE}>
          <FailedLoad size='line' isInRow title={LOAD_FAILED} failure={failure} />
          {waitingLink}
        </div>
      ) : (
        <>
          {!data && <span className='sr-only'>Loading your AI allowance</span>}
          <p>
            {words} {data && waitingLink}
          </p>
        </>
      )}
    </div>
  );
}
