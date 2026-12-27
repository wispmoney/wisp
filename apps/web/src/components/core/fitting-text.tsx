import {useRef, useState} from 'react';

import {useMeasured, widthOf} from './use-measured';

type FittingCandidate = {text: string; cutAt?: string};
export type FittingTexts = readonly [FittingCandidate, ...FittingCandidate[]];

type FittingTextProps = {texts: FittingTexts; whole?: boolean; keepsLast?: boolean};

export function FittingText({texts, whole = false, keepsLast = false}: FittingTextProps) {
  const line = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState(0);
  const needed = texts.map(({text, cutAt = text}) => cutAt);
  useMeasured(
    line,
    [whole, ...needed].join('\n'),
    (element) => [...element.querySelectorAll('[data-text]')],
    (element, candidates) => {
      const room = widthOf(element) - parseFloat(getComputedStyle(element).paddingRight);
      const fits = candidates.findIndex((text) => widthOf(text) <= room);
      setAt(fits < 0 ? candidates.length - Number(!whole) : fits);
    },
  );
  const full = texts[0].text;
  const shown = texts[whole ? at : Math.min(at, texts.length - 1)]?.text ?? '';
  return (
    <span
      ref={line}
      data-shortened={shown !== full || undefined}
      className='relative end-room block overflow-hidden'
    >
      {shown !== full && <span className='sr-only'>{full}</span>}
      <span
        data-shown
        aria-hidden={shown !== full || undefined}
        className={keepsLast ? 'block w-0 min-w-full' : 'end-room block truncate'}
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
