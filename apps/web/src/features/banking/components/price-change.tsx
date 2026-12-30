import {useLayoutEffect, useRef, useState} from 'react';

import {MoneyWords} from '@/components/core/figure';
import {cn} from '@/utils/cn';

import type {PriceChangeWords} from '../utils/recurring-format';

export function PriceChange({name, change}: PriceChangeWords) {
  const changeLine = useRef<HTMLSpanElement>(null);
  const [isChangeWrapped, setIsChangeWrapped] = useState(false);
  useLayoutEffect(() => {
    const element = changeLine.current!;
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
      setIsChangeWrapped(element.getBoundingClientRect().height > lineHeight * 1.5);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <span className='flex flex-wrap gap-x-1'>
      <span className={cn('min-w-0', isChangeWrapped ? 'line-clamp-1' : 'line-clamp-2')}>
        {name}
      </span>{' '}
      <span ref={changeLine}>
        <MoneyWords size='amount'>{change}</MoneyWords>
      </span>
    </span>
  );
}
