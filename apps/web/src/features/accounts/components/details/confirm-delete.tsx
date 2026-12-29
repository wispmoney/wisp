import type {ComponentProps} from 'react';

import {TextField} from '@/components/core/field';

import {DELETE_WORD} from '../../utils/delete-word';

export function ConfirmDelete({
  value,
  onValueChange,
  ...props
}: Pick<ComponentProps<typeof TextField>, 'busy'> & {
  value: string;
  onValueChange: (typed: string) => void;
}) {
  return (
    <div className='pt-3'>
      <TextField
        label={`Type ${DELETE_WORD} to confirm`}
        value={value}
        autoComplete='off'
        autoCapitalize='none'
        autoCorrect='off'
        spellCheck={false}
        onChange={(event) => onValueChange(event.target.value)}
        {...props}
      />
    </div>
  );
}
