import {useCallback, useState} from 'react';

import {tagNameTaken, tagSaveFailure} from '@/features/banking/api/use-notes-and-tags';
import {useFormFailure} from '@/hooks/use-form-failure';

import {useOrganizeForm} from './organize-form';

const NO_NAME = 'Enter a name.';

export function useTagFailure(message: string, entered: unknown) {
  const {isLive} = useOrganizeForm();
  const [nameProblem, setNameProblem] = useState<string>();
  const textOf = useCallback(
    (error: unknown) => tagSaveFailure(error, message) ?? message,
    [message],
  );
  const {attempt: attemptAt, ...failure} = useFormFailure(message, entered, {isLive, textOf});
  const attempt = () => {
    const report = attemptAt();
    return (error: unknown) => {
      if (tagNameTaken(error) && isLive()) setNameProblem(textOf(error));
      else report(error);
    };
  };
  return {
    ...failure,
    attempt,
    nameProblem,
    refuseEmpty: () => setNameProblem(NO_NAME),
    clearName: () => setNameProblem(undefined),
  };
}
