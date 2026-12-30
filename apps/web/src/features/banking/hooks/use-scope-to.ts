import {useChangePage} from '@/hooks/use-change-page';
import {keptGrownList} from '@/hooks/use-grown-list';
import type {Opener} from '@/hooks/use-opener';
import {useKeepInEntry} from '@/hooks/use-shown-entry';

export const CHOSEN_ACCOUNTS = 'chosen-accounts';

export function useScopeTo(part: string) {
  const keep = useKeepInEntry();
  const changePage = useChangePage<'/' | '/trends/' | '/trends/categories/$category'>();
  const chip = {part, name: CHOSEN_ACCOUNTS};
  return (
    accounts: string[] | undefined,
    {from = chip, to = chip}: {from?: Opener; to?: Opener} = {},
  ) =>
    void keep({state: {opener: from}}).then(() =>
      changePage({
        search: (search) => ({...search, accounts, day: undefined}),
        state: (state) => ({...keptGrownList(state), opener: to}),
        resetScroll: false,
      }),
    );
}
