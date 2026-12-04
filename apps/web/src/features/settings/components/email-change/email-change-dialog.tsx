import {zodResolver} from '@hookform/resolvers/zod';
import type {Account} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {ReactElement, useState} from 'react';
import {useForm} from 'react-hook-form';

import {PendingLabel} from '@/components/shared/pending-label';
import {TwoFactorCodeField} from '@/components/shared/two-factor-code-field';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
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
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {useTwoFactorEnabled} from '@/hooks/use-current-account';
import {wasToasted} from '@/utils/api';
import {showReauthFailure, twoFactorCodeOrNothing} from '@/utils/reauth';

import {useChangeEmailRequest} from '../../api/use-change-email-request';
import {EmailChangeDto, emailChangeDtoSchema} from '../../types/email-change.dto';

type EmailChangeDialogProps = {
  trigger: ReactElement;
  currentEmail: Account['email'];
};

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function EmailChangeDialog({currentEmail, trigger}: EmailChangeDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const {changeEmailRequest, isPending} = useChangeEmailRequest();
  const twoFactorEnabled = useTwoFactorEnabled();

  const form = useForm<EmailChangeDto>({
    resolver: zodResolver(emailChangeDtoSchema),
    mode: 'onSubmit',
    defaultValues: {newEmail: '', currentPassword: ''},
  });

  const handleOpenChange = (open: boolean) => {
    if (isPending) return;
    setIsOpen(open);
    if (!open) {
      setSentTo(null);
      setFailed(false);
      form.reset();
    }
  };

  const onSubmit = ({newEmail, currentPassword, twoFactorCode}: EmailChangeDto) => {
    setFailed(false);
    const email = normalizeEmail(newEmail);
    if (email === normalizeEmail(currentEmail)) {
      form.setError('newEmail', {message: 'This is already your email.'}, {shouldFocus: true});
      return;
    }

    changeEmailRequest(
      {newEmail: email, currentPassword, ...twoFactorCodeOrNothing(twoFactorCode)},
      {
        onSuccess: () => setSentTo(email),
        onError: (error) => {
          if (error.status === 401) {
            showReauthFailure(form, error, {passwordField: 'currentPassword'});
            return;
          }
          if (!wasToasted(error)) setFailed(true);
        },
      },
    );
  };

  const useDifferentEmail = () => {
    setSentTo(null);
    form.reset();
  };

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={handleOpenChange}>
      <ResponsiveDialogTrigger asChild>{trigger}</ResponsiveDialogTrigger>
      <ResponsiveDialogContent dismiss='cancel' className='md:max-w-md'>
        {sentTo ? (
          <>
            <ResponsiveDialogHeader className='text-start'>
              <ResponsiveDialogTitle>Check your inbox</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                We sent a verification link to
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <ResponsiveDialogBody className='space-y-3 text-body-small text-muted-foreground'>
              <p
                className='font-medium break-all text-foreground'
                data-testid='email-change-sent-to'
              >
                {sentTo}
              </p>
              <p>Your email changes when you open the link.</p>
            </ResponsiveDialogBody>
            <ResponsiveDialogFooter className='gap-2'>
              <ResponsiveDialogClose asChild>
                <Button type='button' className='md:order-2' data-testid='email-change-done-button'>
                  Done
                </Button>
              </ResponsiveDialogClose>
              <Button
                variant='outline'
                type='button'
                onClick={useDifferentEmail}
                className='md:order-1'
                data-testid='use-different-email-button'
              >
                Use a different email
              </Button>
            </ResponsiveDialogFooter>
          </>
        ) : (
          <>
            <ResponsiveDialogHeader className='text-start'>
              <ResponsiveDialogTitle>Change email</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                We&apos;ll send a verification link to your new address. Your current email,{' '}
                <span className='break-all text-foreground'>{currentEmail}</span>, stays active
                until you confirm.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <Form {...form}>
              <form className='grid gap-4' onSubmit={form.handleSubmit(onSubmit)} noValidate>
                <ResponsiveDialogBody className='grid gap-4'>
                  <FormField
                    control={form.control}
                    name='newEmail'
                    render={({field}) => (
                      <FormItem>
                        <FormLabel>New email</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            id='newEmail'
                            type='email'
                            autoCapitalize='none'
                            autoComplete='email'
                            autoCorrect='off'
                            spellCheck={false}
                            disabled={isPending}
                            data-testid='new-email-input'
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='currentPassword'
                    render={({field, fieldState}) => (
                      <PasswordInputField<EmailChangeDto, 'currentPassword'>
                        field={field}
                        fieldState={fieldState}
                        label='Current password'
                        id='email-change-current-password'
                        autoComplete='current-password'
                        disabled={isPending}
                      />
                    )}
                  />
                  {twoFactorEnabled && (
                    <TwoFactorCodeField<EmailChangeDto>
                      control={form.control}
                      name='twoFactorCode'
                      id='email-change-two-factor-code'
                      disabled={isPending}
                    />
                  )}
                  {failed && (
                    <Alert variant='destructive' role='alert'>
                      <CircleAlert aria-hidden='true' />
                      <AlertDescription>
                        Couldn&apos;t send a verification link. Try again.
                      </AlertDescription>
                    </Alert>
                  )}
                </ResponsiveDialogBody>
                <ResponsiveDialogFooter className='gap-2'>
                  <Button
                    type='submit'
                    disabled={isPending}
                    className='md:order-2'
                    data-testid='send-verification-link-button'
                  >
                    {isPending ? <PendingLabel>Sending…</PendingLabel> : 'Send verification link'}
                  </Button>
                  <ResponsiveDialogClose asChild>
                    <Button
                      variant='outline'
                      type='button'
                      disabled={isPending}
                      className='md:order-1'
                    >
                      Cancel
                    </Button>
                  </ResponsiveDialogClose>
                </ResponsiveDialogFooter>
              </form>
            </Form>
          </>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
