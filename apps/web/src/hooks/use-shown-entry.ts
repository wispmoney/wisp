import {type HistoryState, useNavigate} from '@tanstack/react-router';

type Kept = {search?: {day: string | undefined}; state?: HistoryState};

export function useKeepInEntry() {
  const navigate = useNavigate();
  return ({search, state}: Kept) =>
    navigate({
      to: '.',
      search: (previous) => ({...previous, ...search}),
      state: (previous) => ({...previous, opener: undefined, ...state}),
      replace: true,
      resetScroll: false,
    });
}
