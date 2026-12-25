import {useLayoutEffect, useRef, useState} from 'react';

type FittingCandidate = {text: string; cutAt?: string};
export type FittingTexts = readonly [FittingCandidate, ...FittingCandidate[]];

export function FittingText({texts, whole = false}: {texts: FittingTexts; whole?: boolean}) {
  const line = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState(0);
  const needed = texts.map(({text, cutAt = text}) => cutAt);
  const key = needed.join('\n');
  useLayoutEffect(() => {
    const element = line.current!;
    const candidates = [...element.querySelectorAll('[data-text]')];
    const measure = () => {
      const room = element.getBoundingClientRect().width;
      const fits = candidates.findIndex((text) => text.getBoundingClientRect().width <= room);
      setAt(fits < 0 ? candidates.length - Number(!whole) : fits);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const watched of [element, ...candidates]) observer.observe(watched);
    return () => observer.disconnect();
  }, [key, whole]);
  const full = texts[0].text;
  const shown = texts[whole ? at : Math.min(at, texts.length - 1)]?.text ?? '';
  return (
    <span ref={line} className='relative block overflow-hidden'>
      {shown !== full && <span className='sr-only'>{full}</span>}
      <span aria-hidden={shown !== full || undefined} className='block truncate'>
        {shown}
      </span>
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
