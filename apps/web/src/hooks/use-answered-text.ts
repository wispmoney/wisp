import {useState} from 'react';

export function useAnsweredText(
  asked: string,
  {isSuccess, isPlaceholderData}: {isSuccess: boolean; isPlaceholderData: boolean},
) {
  const [answered, setAnswered] = useState(asked);
  const isAnswered = isSuccess && !isPlaceholderData;
  if (isAnswered && answered !== asked) setAnswered(asked);
  return isAnswered ? asked : answered;
}
