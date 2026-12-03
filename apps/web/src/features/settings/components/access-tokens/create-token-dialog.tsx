import {zodResolver} from '@hookform/resolvers/zod';
import {CircleAlert, Loader} from 'lucide-react';
import {useState} from 'react';
import {useForm} from 'react-hook-form';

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
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {HttpError, wasToasted} from '@/utils/api';
import {reauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {useCreatePersonalAccessToken} from '../../api/use-personal-access-tokens';
import {
  CreatePersonalAccessTokenDto,
  TOKEN_LIFETIMES,
  createPersonalAccessTokenDtoSchema,
} from '../../types/create-personal-access-token.dto';
import {CopyField} from './copy-field';

type CreateTokenDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Runs after the dialog closes, to place focus on a control that still exists. */
  onClosed?: () => void;
};

/**
 * Give it a new `key` for each opening: every open then starts clean, while a close keeps its content, so a
 * closing reveal does not flash the create form. The secret leaves memory on the next open or unmount.
 */
export function CreateTokenDialog({open, onOpenChange, onClosed}: CreateTokenDialogProps) {
  const [secret, setSecret] = useState<string>();
  const create = useCreatePersonalAccessToken(setSecret);
  const form = useForm<CreatePersonalAccessTokenDto>({
    resolver: zodResolver(createPersonalAccessTokenDtoSchema),
    defaultValues: {name: '', expiresInDays: 90, password: ''},
  });
  const twoFactorEnabled = useTwoFactorEnabled();

  const handleOpenChange = (nextOpen: boolean) => {
    if (create.isPending) return;
    onOpenChange(nextOpen);
    if (!nextOpen) setTimeout(() => onClosed?.(), 250);
  };

  const submit = async ({twoFactorCode, ...dto}: CreatePersonalAccessTokenDto) => {
    try {
      await create.mutateAsync({...dto, ...twoFactorCodeOrNothing(twoFactorCode)});
    } catch (error) {
      // Keep the entered name available for retry. The dialog shows the failure unless the api wrapper toasted it.
      const failure = error instanceof HttpError ? reauthFailure(error) : null;
      if (failure) form.setError(failure.field, {message: failure.message}, {shouldFocus: true});
    }
  };
  const reauthRefused = create.error ? reauthFailure(create.error) !== null : false;

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent dismiss='cancel' className='md:max-w-132'>
        <ResponsiveDialogHeader className='text-start'>
          <ResponsiveDialogTitle>
            {secret ? 'Copy your access token' : 'Create access token'}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {secret
              ? "Copy your access token now. You won't see it again."
              : 'Create a read-only token for an AI tool.'}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        {secret ? (
          <>
            <ResponsiveDialogBody className='space-y-5'>
              <CopyField
                id='created-access-token'
                label='Access token'
                value={secret}
                copyLabel='Copy token'
                errorMessage='Could not copy. Select the token and copy it manually.'
              />
            </ResponsiveDialogBody>
            <ResponsiveDialogFooter>
              <ResponsiveDialogClose asChild>
                <Button className='max-sm:h-11'>Done</Button>
              </ResponsiveDialogClose>
            </ResponsiveDialogFooter>
          </>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(submit)} className='grid gap-4' noValidate>
              <ResponsiveDialogBody className='space-y-3'>
                <FormField
                  control={form.control}
                  name='name'
                  render={({field}) => (
                    <FormItem>
                      <FormLabel>Name</FormLabel>
                      <FormControl>
                        <Input {...field} autoComplete='off' disabled={create.isPending} />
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
                            TOKEN_LIFETIMES.find((lifetime) => lifetime.value === value)?.days ??
                              null,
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
                {create.isPending && (
                  <p role='status' className='text-body-small text-muted-foreground'>
                    Keep this dialog open while your token is being created.
                  </p>
                )}
                {create.isError && !wasToasted(create.error) && !reauthRefused && (
                  <Alert role='alert' variant='destructive'>
                    <CircleAlert aria-hidden='true' />
                    <AlertDescription className='text-foreground'>
                      Couldn&apos;t create your token. Try again.
                    </AlertDescription>
                  </Alert>
                )}
              </ResponsiveDialogBody>
              <ResponsiveDialogFooter className='gap-2'>
                <Button
                  type='submit'
                  disabled={create.isPending}
                  className='max-sm:h-11 md:order-2'
                >
                  {create.isPending ? (
                    <>
                      <Loader className='size-4 animate-slow-spin' />
                      Creating…
                    </>
                  ) : (
                    'Create token'
                  )}
                </Button>
                <ResponsiveDialogClose asChild>
                  <Button
                    type='button'
                    variant='outline'
                    disabled={create.isPending}
                    className='max-sm:h-11 md:order-1'
                  >
                    Cancel
                  </Button>
                </ResponsiveDialogClose>
              </ResponsiveDialogFooter>
            </form>
          </Form>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
