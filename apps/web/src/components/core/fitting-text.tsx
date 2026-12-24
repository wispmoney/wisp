import {useLayoutEffect, useRef, useState} from 'react';

export type FittingTexts = readonly [string, ...string[]];

export function FittingText({texts}: {texts: FittingTexts}) {
  const line = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState(0);
  const key = texts.join('\n');
  useLayoutEffect(() => {
    const element = line.current!;
    const candidates = [...element.querySelectorAll('[data-text]')];
    const measure = () => {
      const room = element.getBoundingClientRect().width;
      const fits = candidates.findIndex((text) => text.getBoundingClientRect().width <= room);
      setAt(fits < 0 ? candidates.length - 1 : fits);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const watched of [element, ...candidates]) observer.observe(watched);
    return () => observer.disconnect();
  }, [key]);
  const shown = texts[Math.min(at, texts.length - 1)];
  return (
    <span ref={line} className='relative block overflow-hidden'>
      {shown !== texts[0] && <span className='sr-only'>{texts[0]}</span>}
      <span aria-hidden={shown !== texts[0] || undefined} className='block truncate'>
        {shown}
      </span>
      {texts.map((text) => (
        <span
          key={text}
          aria-hidden
          data-text={text}
          className='invisible absolute top-0 left-0 whitespace-nowrap after:content-[attr(data-text)]'
        />
      ))}
    </span>
  );
}
