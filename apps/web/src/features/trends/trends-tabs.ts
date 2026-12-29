import type {TrendsView} from './types/trends-search';

export const TRENDS_TABS = [
  {value: 'spending', label: 'Spending'},
  {value: 'income', label: 'Income'},
  {value: 'left-over', label: 'Left over'},
  {value: 'balance', label: 'Balance'},
] satisfies {value: TrendsView; label: string}[];
