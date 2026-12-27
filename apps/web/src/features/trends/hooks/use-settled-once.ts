import {useState} from 'react';

export function useSettledOnce(isSettled: boolean) {
  const [wasSettled, setWasSettled] = useState(isSettled);
  if (isSettled && !wasSettled) setWasSettled(true);
  return isSettled || wasSettled;
}
