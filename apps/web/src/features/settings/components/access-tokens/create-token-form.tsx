import {zodResolver} from '@hookform/resolvers/zod';
import {useState} from 'react';
import {Controller, useForm, useWatch} from 'react-hook-form';

import {Button} from '@/components/core/button';
import {CopyField, TextField} from '@/components/core/field';
import {SelectField} from '@/components/core/select-field';
import {StepMovement} from '@/components/core/step-movement';
import {twoFactorCodeOrNothing} from '@/utils/reauth';

import {useCreatePersonalAccessToken} from '../../api/use-personal-access-tokens';
import {
  CreatePersonalAccessTokenDto,
  TOKEN_LIFETIMES,
  TokenLifetime,
  createPersonalAccessTokenDtoSchema,
} from '../../types/create-personal-access-token.dto';
import {FormButtons} from '../form-buttons';
import {CurrentPasswordField, LoginCodeField} from '../reauth-fields';
import {SettingsFormActions} from '../settings-form-actions';
import {useFormFailure} from '../use-form-failure';
import {useReauth} from '../use-reauth';
import {useSettingsForm, useShowsOnce} from '../use-settings-form';

export function CreateTokenForm({
  defaultExpiresInDays = 90,
}: {
  defaultExpiresInDays?: TokenLifetime;
}) {
  const {close, hold} = useSettingsForm();
  const [secret, setSecret] = useState<string>();
  useShowsOnce(secret !== undefined);
  const create = useCreatePersonalAccessToken(setSecret);
  const form = useForm<CreatePersonalAccessTokenDto>({
    resolver: zodResolver(createPersonalAccessTokenDtoSchema),
    defaultValues: {name: '', expiresInDays: defaultExpiresInDays, password: ''},
  });
  const {asksForCode, showFailure} = useReauth(form);
  const failure = useFormFailure(
    "Couldn't create your token. Try again.",
    useWatch({control: form.control}),
  );
  const busy = create.isPending;

  const submit = async ({twoFactorCode, ...dto}: CreatePersonalAccessTokenDto) => {
    const reportFailure = failure.attempt();
    hold(true);
    try {
      await create.mutateAsync({...dto, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      if (!showFailure(error)) reportFailure(error);
    } finally {
      hold(false);
    }
  };

  if (secret)
    return (
      <StepMovement step='token' place={1}>
        <div className='grid grid-cols-1 gap-4 font-text'>
          <p className='text-copy text-balance text-ink-soft'>
            Copy your access token now. You won&apos;t see it again.
          </p>
          <CopyField label='Access token' value={secret} copyLabel='Copy token' />
          <SettingsFormActions>
            <Button onClick={close}>Done</Button>
          </SettingsFormActions>
        </div>
      </StepMovement>
    );

  return (
    <StepMovement step='form' place={0}>
      <form className='grid grid-cols-1 gap-4' onSubmit={form.handleSubmit(submit)} noValidate>
        <Controller
          control={form.control}
          name='name'
          render={({field, fieldState: {error}}) => (
            <TextField
              {...field}
              label='Name'
              hint='Name it after the tool that uses it, so you can tell your tokens apart.'
              autoComplete='off'
              autoFocus
              busy={busy}
              failure={{
                text: error?.message,
                room: ['Enter a token name.', 'Use 100 characters or fewer.'],
              }}
            />
          )}
        />
        <Controller
          control={form.control}
          name='expiresInDays'
          render={({field}) => (
            <SelectField
              label='Expiration'
              busy={busy}
              value={String(field.value ?? 'never')}
              options={TOKEN_LIFETIMES}
              onValueChange={(value) =>
                field.onChange(
                  TOKEN_LIFETIMES.find((lifetime) => lifetime.value === value)?.days ?? null,
                )
              }
            />
          )}
        />
        <CurrentPasswordField control={form.control} name='password' busy={busy} />
        {asksForCode && <LoginCodeField control={form.control} name='twoFactorCode' busy={busy} />}
        <FormButtons
          failure={failure.inPlace}
          line='Create a read-only token for an AI tool.'
          action='create'
          busy={busy}
          busyLabel='Creating…'
          submit='Create token'
          leaveLocked={busy}
          onLeave={close}
        />
      </form>
    </StepMovement>
  );
}
