import {zodResolver} from '@hookform/resolvers/zod';
import {CircleAlert} from 'lucide-react';
import {useEffect, useState} from 'react';
import {useForm} from 'react-hook-form';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {wasToasted} from '@/utils/api';
import {reauthFailure, showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {useCreatePersonalAccessToken} from '../../api/use-personal-access-tokens';
import {
  CreatePersonalAccessTokenDto,
  TOKEN_LIFETIMES,
  TokenLifetime,
  createPersonalAccessTokenDtoSchema,
} from '../../types/create-personal-access-token.dto';
import {SettingsFormActions} from '../settings-form';
import {useSettingsForm} from '../use-settings-form';
import {CopyField} from './copy-field';

/**
 * A new token's name, lifetime and password, then the token itself, shown once with Copy. Each opening mounts a fresh
 * form, and the token leaves memory when the form closes.
 */
export function CreateTokenForm({
  defaultExpiresInDays = 90,
}: {
  defaultExpiresInDays?: TokenLifetime;
}) {
  const {close, hold} = useSettingsForm();
  const [secret, setSecret] = useState<string>();
  const create = useCreatePersonalAccessToken(setSecret);
  // Leaving while the token is created would drop it, and it is shown only once.
  useEffect(() => {
    hold(create.isPending);
    return () => hold(false);
  }, [create.isPending, hold]);
  const form = useForm<CreatePersonalAccessTokenDto>({
    resolver: zodResolver(createPersonalAccessTokenDtoSchema),
    defaultValues: {name: '', expiresInDays: defaultExpiresInDays, password: ''},
  });
  const twoFactorEnabled = useTwoFactorEnabled();

  const submit = async ({twoFactorCode, ...dto}: CreatePersonalAccessTokenDto) => {
    try {
      await create.mutateAsync({...dto, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      // Keep the entered name for a retry. The form shows the failure unless the api wrapper toasted it.
      showReauthFailure(form, error);
    }
  };
  const reauthRefused = create.error ? reauthFailure(create.error) !== null : false;

  if (secret)
    return (
      <div className='grid gap-4'>
        <p className='text-body-small text-muted-foreground'>
          Copy your access token now. You won&apos;t see it again.
        </p>
        <CopyField
          id='created-access-token'
          label='Access token'
          value={secret}
          copyLabel='Copy token'
          errorMessage='Could not copy. Select the token and copy it manually.'
        />
        <SettingsFormActions>
          <Button onClick={close}>Done</Button>
        </SettingsFormActions>
      </div>
    );

  return (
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
            <FormItem>
              <FormLabel>Expiration</FormLabel>
              <Select
                disabled={create.isPending}
                value={String(field.value ?? 'never')}
                onValueChange={(value) =>
                  field.onChange(
                    TOKEN_LIFETIMES.find((lifetime) => lifetime.value === value)?.days ?? null,
                  )
                }
              >
                <FormControl>
                  <SelectTrigger className='max-sm:h-11'>
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {TOKEN_LIFETIMES.map((lifetime) => (
                    <SelectItem key={lifetime.value} value={lifetime.value}>
                      {lifetime.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name='password'
          render={({field, fieldState}) => (
            <PasswordInputField<CreatePersonalAccessTokenDto, 'password'>
              field={field}
              fieldState={fieldState}
              label='Your password'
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
        {create.isError && !wasToasted(create.error) && !reauthRefused && (
          <Alert role='alert' variant='destructive'>
            <CircleAlert aria-hidden='true' />
            <AlertDescription>Couldn&apos;t create your token. Try again.</AlertDescription>
          </Alert>
        )}
        <SettingsFormActions>
          <Button type='submit' disabled={create.isPending}>
            {create.isPending ? <PendingLabel>Creating…</PendingLabel> : 'Create token'}
          </Button>
          <Button type='button' variant='outline' disabled={create.isPending} onClick={close}>
            Cancel
          </Button>
        </SettingsFormActions>
      </form>
    </Form>
  );
}
