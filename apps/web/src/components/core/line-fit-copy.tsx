import type {Ref} from 'react';

export function LineFitCopy({ref, words}: {ref?: Ref<HTMLSpanElement>; words: string}) {
  return (
    <span
      ref={ref}
      data-line-fit
      aria-hidden
      className='invisible absolute inset-0 overflow-hidden'
    >
      <span
        data-title={words}
        className='absolute whitespace-nowrap after:content-[attr(data-title)]'
      />
    </span>
  );
}
