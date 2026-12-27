import {useRef, useState} from 'react';

import {cn} from '@/utils/cn';

import {useMeasured, widthOf} from './use-measured';

type FittingCandidate = {text: string; cutAt?: string};
export type FittingTexts = readonly [FittingCandidate, ...FittingCandidate[]];

type FittingTextProps = {
  texts: FittingTexts;
  whole?: boolean;
  wraps?: boolean;
  keepsLast?: boolean;
};

export function FittingText({
  texts,
  whole = false,
  wraps = false,
  keepsLast = false,
}: FittingTextProps) {
  const line = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState(0);
  const needed = texts.map(({text, cutAt = text}) => cutAt);
  useMeasured(
    line,
    [whole, wraps, ...needed].join('\n'),
    (element) => [...element.querySelectorAll('[data-text]')],
    (element, candidates) => {
      const room = widthOf(element);
      const fits = candidates.findIndex((text) => widthOf(text) <= room);
      setAt(fits < 0 ? candidates.length - Number(!whole && !wraps) : fits);
    },
  );
  const full = texts[0].text;
  const shown = texts[whole ? at : Math.min(at, texts.length - 1)]?.text ?? '';
  const isWrapped = wraps && at === texts.length;
  return (
    <span
      ref={line}
      data-shortened={shown !== full || undefined}
      className='relative block clip-room'
    >
      {shown !== full && <span className='sr-only'>{full}</span>}
      <span
        data-shown
        aria-hidden={shown !== full || undefined}
        className={cn(
          'block',
          keepsLast && 'w-0 min-w-full',
          isWrapped && 'whitespace-normal',
          !keepsLast && !isWrapped && 'truncate clip-room',
        )}
      >
        {shown}
      </span>
      {keepsLast && (
        <span
          aria-hidden
          data-least={texts[texts.length - 1].text}
          className='invisible block h-0 whitespace-nowrap after:content-[attr(data-least)]'
        />
      )}
      {needed.map((text, index) => (
        <span
          key={index}
          aria-hidden
          data-text={text}
          className='invisible absolute top-0 left-0 whitespace-nowrap after:content-[attr(data-text)]'
        />
      ))}
    </span>
  );
}
