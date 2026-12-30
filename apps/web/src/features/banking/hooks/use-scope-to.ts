import {keptGrownList} from '@/hooks/use-grown-list';
import {type Opener, useLeavePage} from '@/hooks/use-opener';

export const CHOSEN_ACCOUNTS = 'chosen-accounts';

const forAccounts =
  (accounts: string[] | undefined) =>
  <Search extends object>(search: Search) => ({...search, accounts, day: undefined});

export function useScopeTo(part: string) {
  const leave = useLeavePage();
  const chip = {part, name: CHOSEN_ACCOUNTS};
  return (
    accounts: string[] | undefined,
    {from = chip, to = chip}: {from?: Opener; to?: Opener} = {},
  ) =>
    leave(from, {
      to: '.',
      search: forAccounts(accounts),
      state: (previous) => ({...keptGrownList(previous), opener: to}),
      resetScroll: false,
    });
}
