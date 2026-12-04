import {
  type OperatorChange,
  type OperatorControl,
  type OperatorControlSettings,
  SIGN_UP_DAILY_LIMIT_MAX,
  SUPPORT_BANNER_MAX_LENGTH,
} from '@wisp/contracts';
import {format} from 'date-fns';
import {type ReactNode, useId, useState} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {LoadErrorState} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from '@/components/ui/card';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {SIGN_UP_REFUSAL_MESSAGES} from '@/features/auth/utils/sign-up-refusal';
import {wasToasted} from '@/utils/api';

import {
  useOperatorChanges,
  useOperatorSettings,
  useSetNotCounted,
  useUpdateOperatorSettings,
} from '../api/use-operator-panels';

const SAVE_FAILED = "Couldn't save. Try again.";

const CONTROL_LABELS: Record<OperatorControl, string> = {
  support_banner: 'Support banner',
  sign_up_daily_limit: 'Daily sign-up limit',
  not_counted: 'Not counted',
};

export function OperatorControls() {
  const settings = useOperatorSettings();
  const savedControls = () => {
    if (settings.isPending) return null;
    if (settings.error)
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load the controls"
          error={settings.error}
          onRetry={settings.refetch}
        />
      );
    return (
      <>
        <BannerControl saved={settings.data} />
        <DailyLimitControl saved={settings.data} />
      </>
    );
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Controls</h2>
        </CardTitle>
        <CardDescription>
          Changes take effect at once. The log below lists each one.
        </CardDescription>
      </CardHeader>
      <CardContent className='grid gap-6'>
        {savedControls()}
        <NotCountedControl />
        <ChangeLog />
      </CardContent>
    </Card>
  );
}

function Control({
  id,
  title,
  description,
  status,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  status: string;
  children: ReactNode;
}) {
  return (
    <section className='grid gap-2' aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className='text-body font-medium'>
        {title}
      </h3>
      <p id={`${id}-description`} className='text-body-small text-muted-foreground'>
        {description}
      </p>
      {children}
      <p role='status' aria-live='polite' className='min-h-5 text-body-small text-muted-foreground'>
        {status}
      </p>
    </section>
  );
}

/** Saves one setting and reports the result in the control's status line. */
function useSaveSetting() {
  const {mutateAsync, isPending} = useUpdateOperatorSettings();
  const [status, setStatus] = useState('');
  const save = async (update: Partial<OperatorControlSettings>, saved: string) => {
    setStatus('');
    try {
      await mutateAsync(update);
      setStatus(saved);
    } catch (error) {
      if (!wasToasted(error)) setStatus(SAVE_FAILED);
    }
  };
  return {save, isPending, status, clearStatus: () => setStatus('')};
}

function BannerControl({saved}: {saved: OperatorControlSettings}) {
  const id = useId();
  const [draft, setDraft] = useState(saved.supportBanner);
  const {save, isPending, status, clearStatus} = useSaveSetting();
  const text = draft.trim();
  return (
    <Control
      id={id}
      title='Support banner'
      description='Shows on Help and at the top of Settings, for everyone. Leave it empty to show none.'
      status={status}
    >
      <form
        className='flex flex-col gap-2 sm:flex-row'
        onSubmit={(event) => {
          event.preventDefault();
          if (!isPending)
            void save({supportBanner: text}, text === '' ? 'Banner removed.' : 'Banner saved.');
        }}
      >
        <Label htmlFor={id} className='sr-only'>
          Support banner text
        </Label>
        <Input
          id={id}
          value={draft}
          maxLength={SUPPORT_BANNER_MAX_LENGTH}
          autoComplete='off'
          aria-describedby={`${id}-description`}
          disabled={isPending}
          className='max-sm:h-11'
          onChange={(event) => {
            setDraft(event.target.value);
            clearStatus();
          }}
        />
        <Button
          type='submit'
          disabled={isPending || text === saved.supportBanner}
          className='max-sm:h-11'
        >
          {isPending ? <PendingLabel>Saving…</PendingLabel> : 'Save banner'}
        </Button>
      </form>
    </Control>
  );
}

function DailyLimitControl({saved}: {saved: OperatorControlSettings}) {
  const id = useId();
  const [draft, setDraft] = useState(String(saved.signUpDailyLimit));
  const {save, isPending, status, clearStatus} = useSaveSetting();
  const limit = /^\d+$/.test(draft.trim()) ? Number(draft.trim()) : null;
  const valid = limit !== null && limit <= SIGN_UP_DAILY_LIMIT_MAX;
  return (
    <Control
      id={id}
      title='Daily sign-up limit'
      description={`Once a day's sign-ups reach the limit, sign-up shows "${SIGN_UP_REFUSAL_MESSAGES.sign_up_paused}" until midnight, Amsterdam time, and you get an email. A limit of 0 closes sign-up at once.`}
      status={status}
    >
      <form
        className='flex flex-col gap-2 sm:flex-row'
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !isPending)
            void save(
              {signUpDailyLimit: limit},
              limit === 0 ? 'Sign-up is closed.' : `Limit saved: ${limit} a day.`,
            );
        }}
      >
        <Label htmlFor={id} className='sr-only'>
          Sign-ups a day
        </Label>
        <Input
          id={id}
          type='number'
          inputMode='numeric'
          min={0}
          max={SIGN_UP_DAILY_LIMIT_MAX}
          step={1}
          value={draft}
          aria-describedby={`${id}-description`}
          disabled={isPending}
          className='numeric max-sm:h-11 sm:w-32'
          onChange={(event) => {
            setDraft(event.target.value);
            clearStatus();
          }}
        />
        <Button
          type='submit'
          disabled={isPending || !valid || limit === saved.signUpDailyLimit}
          className='max-sm:h-11'
        >
          {isPending ? <PendingLabel>Saving…</PendingLabel> : 'Save limit'}
        </Button>
      </form>
    </Control>
  );
}

function NotCountedControl() {
  const id = useId();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('');
  const {mutateAsync, isPending, variables} = useSetNotCounted();
  const address = email.trim();

  const mark = async (notCounted: boolean) => {
    setStatus('');
    try {
      const {matched} = await mutateAsync({email: address, notCounted});
      if (!matched) setStatus('No account has this email.');
      else setStatus(notCounted ? 'Left out of the counts.' : 'Counted again.');
    } catch (error) {
      if (!wasToasted(error)) setStatus(SAVE_FAILED);
    }
  };

  return (
    <Control
      id={id}
      title='Not counted'
      description='Leave your own and test accounts out of every count. You only see whether the email matched an account.'
      status={status}
    >
      <form
        className='flex flex-col gap-2 sm:flex-row'
        onSubmit={(event) => {
          event.preventDefault();
          if (address !== '' && !isPending) void mark(true);
        }}
      >
        <Label htmlFor={id} className='sr-only'>
          Account email
        </Label>
        <Input
          id={id}
          type='email'
          value={email}
          maxLength={255}
          autoComplete='off'
          placeholder='Account email'
          aria-describedby={`${id}-description`}
          disabled={isPending}
          className='max-sm:h-11'
          onChange={(event) => {
            setEmail(event.target.value);
            setStatus('');
          }}
        />
        <Button type='submit' disabled={isPending || address === ''} className='max-sm:h-11'>
          {isPending && variables?.notCounted ? (
            <PendingLabel>Saving…</PendingLabel>
          ) : (
            'Leave out of counts'
          )}
        </Button>
        <Button
          type='button'
          variant='outline'
          disabled={isPending || address === ''}
          className='max-sm:h-11'
          onClick={() => void mark(false)}
        >
          {isPending && variables?.notCounted === false ? (
            <PendingLabel>Saving…</PendingLabel>
          ) : (
            'Count again'
          )}
        </Button>
      </form>
    </Control>
  );
}

function changeValue(change: OperatorChange) {
  if (change.control === 'not_counted')
    return change.value === 'set' ? 'Left out' : 'Counted again';
  if (change.control === 'support_banner' && change.value === '') return 'Removed';
  return change.value;
}

function ChangeLog() {
  const changes = useOperatorChanges();
  const changeList = () => {
    if (changes.isPending) return null;
    if (changes.error)
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load the changes"
          error={changes.error}
          onRetry={changes.refetch}
        />
      );
    if (changes.data.changes.length === 0)
      return <p className='text-body-small text-muted-foreground'>No changes yet.</p>;
    return (
      <ul className='divide-y rounded-lg border' aria-label='Latest changes'>
        {changes.data.changes.map((change, index) => (
          <li key={`${change.at}-${index}`} className='grid gap-0.5 px-3 py-2'>
            <p className='text-body wrap-anywhere'>
              <span className='font-medium'>{CONTROL_LABELS[change.control]}</span>{' '}
              <span className='text-muted-foreground'>{changeValue(change)}</span>
            </p>
            <p className='text-body-small wrap-anywhere text-muted-foreground'>
              {format(new Date(change.at), 'd MMM yyyy, HH:mm')} by{' '}
              {change.operator ?? 'a deleted account'}
            </p>
          </li>
        ))}
      </ul>
    );
  };
  return (
    <section className='grid gap-2'>
      <h3 className='text-body font-medium'>Latest changes</h3>
      {changeList()}
    </section>
  );
}
