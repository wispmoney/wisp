import type {ComponentProps} from 'react';

import {TextField} from '@/components/core/field';
import {EMAIL_PROBLEMS} from '@/types/validation';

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
