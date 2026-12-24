import type {ComponentProps} from 'react';

import {TextField} from '@/components/core/field';

const EMAIL_PROBLEMS = [
  'Please enter a valid email address.',
  'Email address must be less than 256 characters.',
] as const;

type EmailFieldProps = Omit<
  ComponentProps<typeof TextField>,
  'label' | 'type' | 'failure' | 'autoComplete'
> & {
  problem?: string;
  otherProblems?: readonly string[];
};

export function EmailField({problem, otherProblems = [], ...props}: EmailFieldProps) {
  return (
    <TextField
      label='Email'
      type='email'
      placeholder='example@domain.com'
      autoCapitalize='none'
      autoComplete='email'
      autoCorrect='off'
      spellCheck={false}
      failure={{text: problem, room: [...EMAIL_PROBLEMS, ...otherProblems]}}
      {...props}
    />
  );
}
