import {zodResolver} from '@hookform/resolvers/zod';
import {useState} from 'react';
import {useForm, useWatch} from 'react-hook-form';

import {SelectField} from '@/components/core/select-field';
import {StepMovement} from '@/components/core/step-movement';
import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Button} from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {Input} from '@/components/ui/input';
import {PasswordInputField} from '@/components/ui/password-input-field';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {useCreatePersonalAccessToken} from '../../api/use-personal-access-tokens';
import {
  CreatePersonalAccessTokenDto,
  TOKEN_LIFETIMES,
  TokenLifetime,
  createPersonalAccessTokenDtoSchema,
} from '../../types/create-personal-access-token.dto';
import {SettingsFormActions} from '../settings-form-actions';
import {useFormFailure} from '../use-form-failure';
import {useSettingsForm, useShowsOnce} from '../use-settings-form';
import {CopyField} from './copy-field';

const CREATE_FAILED = "Couldn't create your token. Try again.";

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
  const failure = useFormFailure(CREATE_FAILED, useWatch({control: form.control}));
  const twoFactorEnabled = useTwoFactorEnabled();

  const submit = async ({twoFactorCode, ...dto}: CreatePersonalAccessTokenDto) => {
    const reportFailure = failure.attempt();
    hold(true);
    try {
      await create.mutateAsync({...dto, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      if (!showReauthFailure(form, error)) reportFailure(error);
    } finally {
      hold(false);
    }
  };

  if (secret)
    return (
      <StepMovement step='token' place={1} className='grid gap-4'>
        <p className='text-body-small text-muted-foreground'>
          Copy your access token now. You won&apos;t see it again.
        </p>
        <CopyField
          id='created-access-token'
          label='Access token'
          value={secret}
          copyLabel='Copy token'
          errorMessage="Couldn't copy. Select the token and copy it."
        />
        <SettingsFormActions>
          <Button onClick={close}>Done</Button>
        </SettingsFormActions>
      </StepMovement>
    );

  return (
    <StepMovement step='form' place={0}>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} className='grid gap-4' noValidate>
          <p className='text-body-small text-muted-foreground'>
            Create a read-only token for an AI tool.
          </p>
          <FormField
            control={form.control}
            name='name'
            render={({field}) => (
              <FormItem>
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete='off' autoFocus disabled={create.isPending} />
                </FormControl>
                <FormDescription>
                  Name it after the tool that uses it, so you can tell your tokens apart.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='expiresInDays'
            render={({field}) => (
              <SelectField
                label='Expiration'
                disabled={create.isPending}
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
          <FormField
            control={form.control}
            name='password'
            render={({field, fieldState}) => (
              <PasswordInputField<CreatePersonalAccessTokenDto, 'password'>
                field={field}
                fieldState={fieldState}
                label='Current password'
                id='create-token-password'
                autoComplete='current-password'
                disabled={create.isPending}
              />
            )}
          />
          {twoFactorEnabled && (
            <TwoFactorCodeField<CreatePersonalAccessTokenDto>
              control={form.control}
              name='twoFactorCode'
              id='create-token-two-factor-code'
              disabled={create.isPending}
            />
          )}
          <SettingsFormActions failure={failure.inPlace}>
            <Button type='submit' disabled={create.isPending}>
              {create.isPending ? <PendingLabel>Creating…</PendingLabel> : 'Create token'}
            </Button>
            <Button type='button' variant='outline' disabled={create.isPending} onClick={close}>
              Cancel
            </Button>
          </SettingsFormActions>
        </form>
      </Form>
    </StepMovement>
  );
}
