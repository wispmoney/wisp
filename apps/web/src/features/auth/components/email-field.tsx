import type {ComponentProps} from 'react';

import {TextField} from '@/components/core/field';

type EmailFieldProps = Omit<
  ComponentProps<typeof TextField>,
  'label' | 'type' | 'failure' | 'autoComplete'
> & {
  problem?: string;
};

export function EmailField({problem, ...props}: EmailFieldProps) {
  return (
    <TextField
      label='Email'
      type='email'
      placeholder='example@domain.com'
      autoCapitalize='none'
      autoComplete='email'
      autoCorrect='off'
      spellCheck={false}
      failure={{text: problem}}
      {...props}
    />
  );
}
