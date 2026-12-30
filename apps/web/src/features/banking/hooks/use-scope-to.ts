import {type NavigateOptions, useMatch, useSearch} from '@tanstack/react-router';

import {keptGrownList} from '@/hooks/use-grown-list';
import {type Opener, useLeavePage} from '@/hooks/use-opener';
import {useIsNextLoading, useShownEntry} from '@/hooks/use-shown-entry';

export const CHOSEN_ACCOUNTS = 'chosen-accounts';

export function useScopeTo(part: string) {
  const leave = useLeavePage();
  const isNextLoading = useIsNextLoading();
  const entry = useShownEntry();
  const search = useSearch({strict: false});
  const page = useMatch({
    strict: false,
    select: ({pathname}) => pathname as NavigateOptions['to'],
  });
  const chip = {part, name: CHOSEN_ACCOUNTS};
  return (
    accounts: string[] | undefined,
    {from = chip, to = chip}: {from?: Opener; to?: Opener} = {},
  ) =>
    leave(from, {
      to: page,
      search: <Search extends object>(previous: Search) => ({
        ...(isNextLoading() ? search : previous),
        accounts,
        day: undefined,
      }),
      state: (previous) => ({
        ...keptGrownList(isNextLoading() ? entry : previous),
        opener: to,
      }),
      resetScroll: false,
    });
}
