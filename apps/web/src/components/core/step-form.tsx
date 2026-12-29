import {type ComponentProps, type ReactNode, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import {FormMessage, type FormMessageContent} from './form-message';
import {heightOf} from './use-measured';

type StepFormProps = Pick<ComponentProps<'form'>, 'onSubmit'> & {
  message: FormMessageContent | null;
  messageId?: string;
  action: ReactNode;
  children?: ReactNode;
};

function useProblemsKeepRoom<E extends HTMLElement>() {
  const problems = useRef<E>(null);
  useLayoutEffect(() => {
    const parts = problems.current!.querySelectorAll<HTMLElement>('[data-failed]');
    const observer = new ResizeObserver(() => {
      for (const part of parts) part.style.minHeight = `${heightOf(part)}px`;
    });
    for (const part of parts) observer.observe(part);
    return () => observer.disconnect();
  });
  return problems;
}

export function StepForm({message, messageId, action, children, onSubmit}: StepFormProps) {
  const form = useProblemsKeepRoom<HTMLFormElement>();
  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      {children && <div className='flex flex-col gap-5.25'>{children}</div>}
      <FormMessage id={messageId} message={message} />
      {action}
    </form>
  );
}

export function StepAction({
  message,
  room,
  children,
}: {
  message: FormMessageContent | null;
  room: readonly string[];
  children: ReactNode;
}) {
  const action = useProblemsKeepRoom<HTMLDivElement>();
  return (
    <div ref={action} className='w-full'>
      <FormMessage message={message} room={room} />
      {children}
    </div>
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
  const links = useProblemsKeepRoom<HTMLDivElement>();
  return (
    <div ref={links}>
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
