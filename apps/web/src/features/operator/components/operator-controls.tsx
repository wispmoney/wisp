import {
  AUTH_ERROR_MESSAGES,
  type OperatorChanges,
  type OperatorControlSettings,
  SIGN_UP_DAILY_LIMIT_MAX,
  SUPPORT_BANNER_MAX_LENGTH,
} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {TextField} from '@/components/core/field';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {useIsOnline} from '@/hooks/use-connection';
import {wasToasted} from '@/utils/api';

import {useSetNotCounted, useUpdateOperatorSettings} from '../api/use-operator-panels';
import {ChangeLog} from './change-log';
import {
  Part,
  ReadSection,
  type SectionPlace,
  type SectionRead,
  StatsSection,
} from './stats-section';

const SAVE_FAILED: FormMessageContent = {kind: 'failure', text: "Couldn't save. Try again."};
const OFFLINE: FormMessageContent = {kind: 'warning', text: 'Offline\u00a0· Connect to save'};
const CONTROLS = {
  title: 'Controls',
  description: 'Changes take effect at once. The log below lists each one.',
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
      <ReadSection {...CONTROLS} failedTitle='' read={settings} place='later'>
        {() => null}
      </ReadSection>
    );
  const saved = place === 'open' ? settings.data : undefined;
  return (
    <StatsSection {...CONTROLS}>
      {settings.failure ? (
        <FailedLoad title="Couldn't load the controls" failure={settings.failure} />
      ) : (
        <>
          <BannerControl saved={saved?.supportBanner} />
          <DailyLimitControl saved={saved?.signUpDailyLimit} />
        </>
      )}
      <NotCountedControl />
      <ChangeLog changes={changes} isOpen={logPlace === 'open'} />
    </StatsSection>
  );
}

function useAnswer() {
  const [answer, setAnswer] = useState<FormMessageContent | null>(null);
  const online = useIsOnline();
  const save = async (request: () => Promise<string>) => {
    setAnswer(null);
    try {
      setAnswer({kind: 'info', text: await request()});
    } catch (error) {
      if (!wasToasted(error)) setAnswer(SAVE_FAILED);
    }
  };
  return {message: online ? answer : OFFLINE, online, save, clear: () => setAnswer(null)};
}

function ControlForm({
  title,
  description,
  message,
  field,
  actions,
  onSubmit,
}: {
  title: string;
  description: string;
  message: FormMessageContent | null;
  field: ReactNode;
  actions: ReactNode;
  onSubmit: () => void;
}) {
  return (
    <Part title={title} description={description}>
      <form
        className='pt-1'
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div className='flex flex-col gap-2.5 wide:flex-row wide:items-end'>
          {field}
          {actions}
        </div>
        <FormMessage message={message} />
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
      className={isOff && !busy ? 'opacity-50' : undefined}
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
      message={message}
      onSubmit={() =>
        void save(async () => {
          await mutateAsync({supportBanner: text});
          setDraft(null);
          return text === '' ? 'Banner removed.' : 'Banner saved.';
        })
      }
      field={
        <div className='min-w-0 flex-1'>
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

function DailyLimitControl({saved}: {saved: number | undefined}) {
  const [draft, setDraft] = useState<string | null>(null);
  const {mutateAsync, isPending} = useUpdateOperatorSettings();
  const {message, online, save, clear} = useAnswer();
  const shown = draft ?? String(saved ?? '');
  const limit = /^\d+$/.test(shown.trim()) ? Number(shown.trim()) : null;
  const isValid = limit !== null && limit <= SIGN_UP_DAILY_LIMIT_MAX;
  return (
    <ControlForm
      title='Daily sign-up limit'
      description={`Once a day's sign-ups reach the limit, sign-up shows "${AUTH_ERROR_MESSAGES.sign_up_paused}" until midnight, Amsterdam time, and you get an email. A limit of 0 closes sign-up at once.`}
      message={message}
      onSubmit={() =>
        void save(async () => {
          await mutateAsync({signUpDailyLimit: limit!});
          setDraft(null);
          return limit === 0 ? 'Sign-up is closed.' : `Limit saved: ${limit} a day.`;
        })
      }
      field={
        <div className='wide:w-40'>
          <TextField
            label='Sign-ups a day'
            type='number'
            inputMode='numeric'
            min={0}
            max={SIGN_UP_DAILY_LIMIT_MAX}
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
    />
  );
}

function NotCountedControl() {
  const [email, setEmail] = useState('');
  const {mutateAsync, isPending, variables} = useSetNotCounted();
  const {message, online, save, clear} = useAnswer();
  const address = email.trim();
  const isOff = !online || address === '';
  const mark = (notCounted: boolean) =>
    void save(async () => {
      const {matched} = await mutateAsync({email: address, notCounted});
      if (!matched) return 'No account has this email.';
      return notCounted ? 'Left out of the counts.' : 'Counted again.';
    });
  return (
    <ControlForm
      title='Not counted'
      description='Leave your own and test accounts out of every count. You only see whether the email matched an account.'
      message={message}
      onSubmit={() => mark(true)}
      field={
        <div className='min-w-0 flex-1'>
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
