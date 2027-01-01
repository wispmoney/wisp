import {
  AUTH_ERROR_MESSAGES,
  DEMO_LIMIT_MAX,
  type OperatorChanges,
  type OperatorControlSettings,
  type OperatorControlSettingsUpdate,
  SIGN_UP_DAILY_LIMIT_MAX,
  SUPPORT_BANNER_MAX_LENGTH,
} from '@wisp/contracts';
import {type ComponentProps, type ReactNode, useState} from 'react';

import {Button} from '@/components/core/button';
import {TableBones} from '@/components/core/data-table';
import {TextField} from '@/components/core/field';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {HoldRoom} from '@/components/core/hold-room';
import {Switch} from '@/components/core/switch';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {emailSchema} from '@/types/validation';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';
import {countLabel} from '@/utils/count-label';

import {useSetNotCounted, useUpdateOperatorSettings} from '../api/use-operator-panels';
import {ChangeLog} from './change-log';
import {
  LaterSection,
  Part,
  SectionContent,
  type SectionPlace,
  type SectionRead,
  StaleLine,
  StatsSection,
} from './stats-section';

const NOT_SAVED = "Couldn't save. Try again.";
const SAVE_FAILED: FormMessageContent = {kind: 'failure', text: NOT_SAVED};
const OFFLINE: FormMessageContent = {kind: 'warning', text: 'Offline\u00a0· Connect to save'};
const answerOf = (text: string): FormMessageContent => ({kind: 'info', text});
const BANNER = {saved: 'Banner saved.', removed: 'Banner removed.'};
const LIMIT = {
  saved: (limit: number) => `Limit saved: ${limit} a day.`,
  closed: 'Sign-up is closed.',
};
const DEMO = {
  open: 'Visitors can start a demo.',
  closed: 'Visitors see the busy page.',
  limited: (limit: number) => `Limit saved: ${limit} at once.`,
  about: (alive = 0) =>
    `${countLabel(alive, 'demo exists', 'demos exist')} now. At the limit, visitors see the busy page and you get an email.`,
};
const NOT_COUNTED = {
  unknown: 'No account has this email.',
  leftOut: 'Left out of the counts.',
  countedAgain: 'Counted again.',
};

type SettingsRead = SectionRead<OperatorControlSettings>;

export function OperatorControls({
  settings,
  changes,
  places: [place, logPlace],
}: {
  settings: SettingsRead;
  changes: SectionRead<OperatorChanges>;
  places: [SectionPlace, SectionPlace];
}) {
  if (place === 'later')
    return (
      <LaterSection>
        <TableBones count={4} />
      </LaterSection>
    );
  const saved = place === 'open' ? settings.data : undefined;
  return (
    <StatsSection
      title='Controls'
      description={
        <StaleLine title="Couldn't update the controls" failure={saved && settings.failure}>
          Changes take effect at once. The log below lists each one.
        </StaleLine>
      }
      isRead
    >
      <SectionContent
        title="Couldn't load the controls"
        missing={saved ? undefined : settings.failure}
        room={<SettingsForms isRoom />}
      >
        <SettingsForms saved={saved} />
      </SectionContent>
      <NotCountedControl />
      <ChangeLog changes={changes} isOpen={logPlace === 'open'} />
    </StatsSection>
  );
}

type FormsState = {saved?: OperatorControlSettings; isRoom?: boolean};

function SettingsForms({saved, isRoom}: FormsState) {
  return (
    <div className='flex flex-col gap-4'>
      <BannerControl saved={saved?.supportBanner} />
      <DailyLimitControl saved={saved?.signUpDailyLimit} />
      <DemoControl saved={saved} isRoom={isRoom} />
    </div>
  );
}

function useAnswer() {
  const [answer, setAnswer] = useState<FormMessageContent | null>(null);
  const online = useIsOnline();
  const save = async (request: () => Promise<string>) => {
    setAnswer(null);
    try {
      setAnswer(answerOf(await request()));
    } catch (error) {
      if (!wasToasted(error)) setAnswer(SAVE_FAILED);
    }
  };
  return {message: online ? answer : OFFLINE, online, save, clear: () => setAnswer(null)};
}

function ControlForm({
  title,
  description,
  answers,
  isShort = false,
  message,
  field,
  actions,
  onSubmit,
}: {
  title: string;
  description: string;
  answers: readonly string[];
  isShort?: boolean;
  message: FormMessageContent | null;
  field: ReactNode;
  actions: ReactNode;
  onSubmit: () => void;
}) {
  return (
    <Part title={title} description={description}>
      <form
        className={cn(
          'grid grid-cols-1 pt-1 wide:items-end wide:gap-x-2.5',
          isShort
            ? 'wide:grid-cols-[--spacing(40)_auto] wide:justify-start'
            : 'wide:grid-cols-[1fr_auto]',
        )}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {field}
        <div className='wide:order-last wide:col-span-2'>
          <HoldRoom
            room={[SAVE_FAILED, OFFLINE, ...answers.map(answerOf)].map((one, index) => (
              <FormMessage key={index} message={one} />
            ))}
          >
            <FormMessage message={message} />
          </HoldRoom>
        </div>
        <div className='flex flex-col gap-2.5 wide:flex-row'>{actions}</div>
      </form>
    </Part>
  );
}

function SaveButton({
  type = 'submit',
  busy,
  isOff,
  onClick,
  children,
}: {
  type?: 'submit' | 'button';
  busy: boolean;
  isOff: boolean;
  onClick?: () => void;
  children: string;
}) {
  return (
    <Button
      type={type}
      variant='field'
      busy={busy}
      busyLabel='Saving…'
      locked={isOff}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function BannerControl({saved}: {saved: string | undefined}) {
  const [draft, setDraft] = useState<string | null>(null);
  const {mutateAsync, isPending} = useUpdateOperatorSettings();
  const {message, online, save, clear} = useAnswer();
  const text = (draft ?? saved ?? '').trim();
  return (
    <ControlForm
      title='Support banner'
      description='Shows on Help and at the top of Settings, for everyone. Leave it empty to show none.'
      answers={Object.values(BANNER)}
      message={message}
      onSubmit={() =>
        void save(async () => {
          await mutateAsync({supportBanner: text});
          setDraft(null);
          return text === '' ? BANNER.removed : BANNER.saved;
        })
      }
      field={
        <div className='min-w-0'>
          <TextField
            label='Support banner text'
            value={draft ?? saved ?? ''}
            maxLength={SUPPORT_BANNER_MAX_LENGTH}
            autoComplete='off'
            busy={isPending}
            disabled={saved === undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              clear();
            }}
          />
        </div>
      }
      actions={
        <SaveButton busy={isPending} isOff={!online || saved === undefined || text === saved}>
          Save banner
        </SaveButton>
      }
    />
  );
}

function LimitControl({
  saved,
  max,
  answer,
  onSave,
  ...form
}: {
  saved: number | undefined;
  max: number;
  answer: (limit: number) => string;
  onSave: (limit: number) => OperatorControlSettingsUpdate;
  label: string;
} & Pick<ComponentProps<typeof ControlForm>, 'title' | 'description' | 'answers'>) {
  const {label, ...words} = form;
  const [draft, setDraft] = useState<string | null>(null);
  const {mutateAsync, isPending} = useUpdateOperatorSettings();
  const {message, online, save, clear} = useAnswer();
  const shown = draft ?? String(saved ?? '');
  const limit = /^\d+$/.test(shown.trim()) ? Number(shown.trim()) : null;
  const isValid = limit !== null && limit <= max;
  return (
    <ControlForm
      isShort
      message={message}
      onSubmit={() =>
        void save(async () => {
          await mutateAsync(onSave(limit!));
          setDraft(null);
          return answer(limit!);
        })
      }
      field={
        <div>
          <TextField
            label={label}
            type='number'
            inputMode='numeric'
            min={0}
            max={max}
            step={1}
            value={shown}
            busy={isPending}
            disabled={saved === undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              clear();
            }}
          />
        </div>
      }
      actions={
        <SaveButton busy={isPending} isOff={!online || !isValid || limit === saved}>
          Save limit
        </SaveButton>
      }
      {...words}
    />
  );
}

const DailyLimitControl = ({saved}: {saved: number | undefined}) => (
  <LimitControl
    title='Daily sign-up limit'
    description={`Once a day's sign-ups reach the limit, sign-up shows "${AUTH_ERROR_MESSAGES.sign_up_paused}" until midnight, Amsterdam time, and you get an email. A limit of 0 closes sign-up at once.`}
    label='Sign-ups a day'
    answers={[LIMIT.saved(SIGN_UP_DAILY_LIMIT_MAX), LIMIT.closed]}
    saved={saved}
    max={SIGN_UP_DAILY_LIMIT_MAX}
    answer={(limit) => (limit === 0 ? LIMIT.closed : LIMIT.saved(limit))}
    onSave={(signUpDailyLimit) => ({signUpDailyLimit})}
  />
);

function DemoSwitch({saved, isRoom}: {saved: boolean | undefined; isRoom?: boolean}) {
  const {mutateAsync, isPending, variables} = useUpdateOperatorSettings();
  const online = useIsOnline();
  const failure = useFailureInPlace(NOT_SAVED);
  const state = {
    label: 'Demo open',
    lineRoom: DEMO.open,
    failure: failure.inPlace,
  };
  if (saved === undefined)
    return <Switch loading still={isRoom} waitsFor='Loading the demo switch' {...state} />;
  return (
    <Switch
      detail={saved ? DEMO.open : DEMO.closed}
      checked={isPending ? variables.demoOpen === true : saved}
      saving={isPending}
      disabled={!online}
      onCheckedChange={(demoOpen) => void mutateAsync({demoOpen}).catch(failure.attempt())}
      {...state}
    />
  );
}

const DemoControl = ({saved, isRoom}: FormsState) => (
  <div>
    <LimitControl
      title='Demo'
      description={DEMO.about(saved?.demosAlive)}
      label='Demos at once'
      answers={[DEMO.limited(DEMO_LIMIT_MAX)]}
      saved={saved?.demoLimit}
      max={DEMO_LIMIT_MAX}
      answer={DEMO.limited}
      onSave={(demoLimit) => ({demoLimit})}
    />
    <DemoSwitch saved={saved?.demoOpen} isRoom={isRoom} />
  </div>
);

function NotCountedControl() {
  const [email, setEmail] = useState('');
  const {mutateAsync, isPending, variables} = useSetNotCounted();
  const {message, online, save, clear} = useAnswer();
  const address = email.trim();
  const isOff = !online || !emailSchema().safeParse(address).success;
  const mark = (notCounted: boolean) =>
    void save(async () => {
      const {matched} = await mutateAsync({email: address, notCounted});
      if (!matched) return NOT_COUNTED.unknown;
      return notCounted ? NOT_COUNTED.leftOut : NOT_COUNTED.countedAgain;
    });
  return (
    <ControlForm
      title='Not counted'
      description='Leave your own and test accounts out of every count. You only see whether the email matched an account.'
      answers={Object.values(NOT_COUNTED)}
      message={message}
      onSubmit={() => mark(true)}
      field={
        <div className='min-w-0'>
          <TextField
            label='Account email'
            type='email'
            value={email}
            maxLength={255}
            autoComplete='off'
            busy={isPending}
            onChange={(event) => {
              setEmail(event.target.value);
              clear();
            }}
          />
        </div>
      }
      actions={
        <>
          <SaveButton busy={isPending && variables.notCounted} isOff={isPending || isOff}>
            Leave out of counts
          </SaveButton>
          <SaveButton
            type='button'
            busy={isPending && !variables.notCounted}
            isOff={isPending || isOff}
            onClick={() => mark(false)}
          >
            Count again
          </SaveButton>
        </>
      }
    />
  );
}
