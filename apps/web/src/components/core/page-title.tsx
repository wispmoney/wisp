import {type ComponentProps, useImperativeHandle, useRef} from 'react';

import {cn} from '@/utils/cn';

import {useLineFit} from './use-line-fit';
import {useTitleFont} from './use-title-font';

const TITLE =
  'grid min-h-control content-center pt-display-top text-title text-[length:var(--text-title-fit)] text-ink outline-none';

export function PageTitle({
  as: Title = 'h1',
  ref,
  ...props
}: Omit<ComponentProps<'h1'>, 'className'> & {as?: 'h1' | 'h2'}) {
  const title = useRef<HTMLHeadingElement>(null);
  useImperativeHandle(ref, () => title.current!, []);
  const font = useTitleFont(title);
  return <Title {...props} ref={title} className={`${font} ${TITLE}`} />;
}

export function LongPageTitle({children}: {children: string}) {
  const title = useRef<HTMLHeadingElement>(null);
  const font = useTitleFont(title);
  const {scale, copy} = useLineFit(children);
  return (
    <h1 ref={title} className={`${font} ${TITLE} relative min-w-0 flex-1`}>
      {copy}
      <span
        className={cn('tracking-(--text-title--letter-spacing)', scale < 1 && 'whitespace-nowrap')}
        style={scale < 1 ? {fontSize: `${scale}em`} : undefined}
      >
        {children}
      </span>
    </h1>
  );
}
