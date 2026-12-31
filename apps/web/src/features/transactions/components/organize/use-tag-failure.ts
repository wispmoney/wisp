import {TAG_ERROR_MESSAGES, type TagColor} from '@wisp/contracts';
import {useCallback, useState} from 'react';

import {tagNameTaken, tagSaveFailure} from '@/features/banking/api/use-notes-and-tags';
import {useFormFailure} from '@/hooks/use-form-failure';

import {useOrganizeForm} from './organize-form';
import {failureTextOf} from './use-tag-write';

const NO_NAME = 'Enter a name.';
export const NAME_PROBLEMS = [TAG_ERROR_MESSAGES.tag_name_taken, NO_NAME] as const;

export function useTagFailure(failed: string, entered: {name: string; color?: TagColor}) {
  const message = `${failed}. Try again.`;
  const {isLive} = useOrganizeForm();
  const [nameProblem, setNameProblem] = useState<string>();
  const textOf = useCallback(
    (error: unknown) => tagSaveFailure(error, failureTextOf(message)(error)) ?? message,
    [message],
  );
  const {attempt: attemptAt, ...failure} = useFormFailure(message, entered, {isLive, textOf});
  const attempt = () => {
    const report = attemptAt();
    const away = {
      title: `${failed}.`,
      description: `You already have a tag named ${entered.name.trim()}.`,
    };
    return (error: unknown) =>
      report(error, tagNameTaken(error) ? {show: setNameProblem, away} : undefined);
  };
  return {
    ...failure,
    attempt,
    nameProblem,
    refuseEmpty: () => setNameProblem(NO_NAME),
    clearName: () => setNameProblem(undefined),
  };
}
