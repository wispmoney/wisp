import type {ComponentProps, ReactNode} from 'react';

import {FormMessage, type FormMessageContent} from './form-message';

type StepFormProps = Pick<ComponentProps<'form'>, 'onSubmit'> & {
  message: FormMessageContent | null;
  messageId?: string;
  action: ReactNode;
  children?: ReactNode;
};

export function StepForm({message, messageId, action, children, onSubmit}: StepFormProps) {
  return (
    <form onSubmit={onSubmit} noValidate>
      <div className='flex flex-col gap-5.25'>{children}</div>
      <FormMessage id={messageId} message={message} />
      {action}
    </form>
  );
}

export const StepNote = ({children}: {children: ReactNode}) => (
  <div className='page-lines pt-3 font-text text-detail leading-snug text-ink-quiet'>
    <p className='max-w-80'>{children}</p>
  </div>
);

export const StepPhrase = ({children}: {children: ReactNode}) => (
  <span className='inline-block'>{children}</span>
);

type StepLinksProps = {above?: ReactNode; isAlone?: boolean; children: ReactNode};

export function StepLinks({above, isAlone = false, children}: StepLinksProps) {
  return (
    <>
      {!isAlone && <div className='min-h-17 pb-5'>{above}</div>}
      <div className='page-lines font-text text-copy text-ink-quiet'>{children}</div>
    </>
  );
}
