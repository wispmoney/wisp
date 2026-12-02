import {zodResolver} from '@hookform/resolvers/zod';
import {useForm} from 'react-hook-form';
import {z} from 'zod';

import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage} from '@/components/ui/form';
import {Input} from '@/components/ui/input';
import {emailSchema} from '@/types/validation';
import {HttpError, wasToasted} from '@/utils/api';

import {useChangeSignUpEmail} from '../../api/use-change-sign-up-email';
import {SIGN_UP_REFUSAL_MESSAGES, signUpRefusal} from '../../utils/sign-up-refusal';

const changeAddressSchema = z.object({email: emailSchema()});
type ChangeAddress = z.infer<typeof changeAddressSchema>;

type ChangeAddressFormProps = {
  onDone: () => void;
};

/** "Wrong address?": the email typed at sign-up, corrected without the password. */
export function ChangeAddressForm({onDone}: ChangeAddressFormProps) {
  const {changeSignUpEmail, isPending} = useChangeSignUpEmail();
  const form = useForm<ChangeAddress>({
    resolver: zodResolver(changeAddressSchema),
    mode: 'onSubmit',
    defaultValues: {email: ''},
  });

  async function onSubmit({email}: ChangeAddress) {
    try {
      await changeSignUpEmail({email});
      onDone();
    } catch (error) {
      if (!(error instanceof HttpError) || wasToasted(error)) return;
      const message =
        error.status === 409
          ? 'This email is already in use.'
          : signUpRefusal(error) === 'disposable_email'
            ? SIGN_UP_REFUSAL_MESSAGES.disposable_email
            : "Couldn't send a code to this address. Try again.";
      form.setError('email', {message}, {shouldFocus: true});
    }
  }

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        noValidate
        className='flex w-full flex-col gap-2'
      >
        <FormField
          control={form.control}
          name='email'
          render={({field}) => (
            <FormItem>
              <FormLabel htmlFor='corrected-email'>Correct email</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  id='corrected-email'
                  type='email'
                  autoCapitalize='none'
                  autoComplete='email'
                  autoCorrect='off'
                  autoFocus
                  disabled={isPending}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className='flex gap-2'>
          <Button
            type='button'
            variant='ghost'
            className='flex-1'
            onClick={onDone}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button type='submit' className='flex-1' disabled={isPending}>
            {isPending ? <PendingLabel>Sending…</PendingLabel> : <span>Send code</span>}
          </Button>
        </div>
      </form>
    </Form>
  );
}
