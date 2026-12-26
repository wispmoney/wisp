import type {ConnectingBank} from '@/utils/connecting-bank';

import type {ConnectResult} from '../use-add-data';

export const CONNECTED_INTRO = 'New transactions arrive by themselves from now on.';

export function returnedWords(result: ConnectResult, bank: ConnectingBank | null) {
  const name = bank?.name ?? 'Your bank';
  switch (result) {
    case 'connected':
      return {title: `${name} connected`, text: CONNECTED_INTRO};
    case 'cancelled':
      return {
        title: `You didn't finish at ${bank?.name ?? 'your bank'}`,
        text: `You left ${bank ? `${bank.name}'s` : "your bank's"} website before approving access. Nothing was connected.`,
      };
    case 'no_accounts':
      return {
        title: `${name} didn't share any accounts`,
        text: 'Nothing was connected. Try again and choose at least one account to share.',
      };
    case 'error':
      return {
        title: `${name} didn't connect`,
        text: "Couldn't finish the connection. Nothing was connected. Try again in a moment.",
      };
  }
}
