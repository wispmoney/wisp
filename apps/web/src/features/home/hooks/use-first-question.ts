import {useState} from 'react';

import {type Need, firstQuestion, needKey} from '../utils/needs';

export function useFirstQuestion(
  needs: Need[] | undefined,
  {isFirstHome, isWaiting}: {isFirstHome: boolean; isWaiting: boolean},
) {
  const [asked, setAsked] = useState<{key: string | undefined} | null>(null);
  if (!isFirstHome || !needs) return needs;
  if (asked) return needs.filter((need) => needKey(need) === asked.key);
  if (isWaiting) return undefined;
  const first = firstQuestion(needs);
  setAsked({key: first && needKey(first)});
  return first ? [first] : [];
}
