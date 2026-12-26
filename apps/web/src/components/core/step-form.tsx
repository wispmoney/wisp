import type {ComponentProps, FormEvent, ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {FormMessage, type FormMessageContent} from './form-message';
import {heightOf} from './use-measured';

type SubmitEvent = Parameters<NonNullable<ComponentProps<'form'>['onSubmit']>>[0];

type StepFormProps = Pick<ComponentProps<'form'>, 'onSubmit'> & {
  message: FormMessageContent | null;
  messageId?: string;
  action: ReactNode;
  children?: ReactNode;
};

const holdRoom = ({currentTarget}: FormEvent<HTMLFormElement>) => {
  for (const part of currentTarget.querySelectorAll<HTMLElement>('[data-failed]'))
    part.style.minHeight = `${heightOf(part)}px`;
};

const giveRoomBack = (form: HTMLFormElement) => {
  for (const part of form.querySelectorAll<HTMLElement>('[style*="min-height"]'))
    part.style.minHeight = '';
};

export function StepForm({message, messageId, action, children, onSubmit}: StepFormProps) {
  const submit = (event: SubmitEvent) => {
    giveRoomBack(event.currentTarget);
    onSubmit?.(event);
  };
  return (
    <form onInputCapture={holdRoom} onSubmit={submit} noValidate>
      {children && <div className='flex flex-col gap-5.25'>{children}</div>}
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

type StepLinksProps = {children: ReactNode} & (
  | {note?: ReactNode; keepsNoteRoom?: boolean; message?: undefined}
  | {message: FormMessageContent | null; note?: undefined; keepsNoteRoom?: undefined}
);

export function StepLinks({note, keepsNoteRoom = false, message, children}: StepLinksProps) {
  const hasNoteRoom = keepsNoteRoom || note !== undefined;
  return (
    <div>
      {hasNoteRoom && <div className='min-h-17 pb-5'>{note}</div>}
      {message !== undefined && <FormMessage message={message} />}
      <div
        className={cn(
          'page-lines font-text text-copy text-ink-quiet',
          !hasNoteRoom && message === undefined && 'mt-8',
        )}
      >
        {children}
      </div>
    </div>
  );
}
