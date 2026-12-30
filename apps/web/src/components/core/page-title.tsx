import {type ComponentProps, useImperativeHandle, useRef} from 'react';

import {cn} from '@/utils/cn';

import {PAGE_TITLE, TITLE_BESIDE_SIGN, roomInAnyFont} from './page-look';
import {useLineFit} from './use-line-fit';
import {useTitleFont} from './use-title-font';

type PageTitleProps = Omit<ComponentProps<'h1'>, 'className'> & {
  as?: 'h1' | 'h2';
  besideSign?: boolean;
};

export function PageTitle({as: Title = 'h1', besideSign = false, ref, ...props}: PageTitleProps) {
  const title = useRef<HTMLHeadingElement>(null);
  useImperativeHandle(ref, () => title.current!, []);
  const font = useTitleFont(title);
  const size = besideSign ? ` ${TITLE_BESIDE_SIGN}` : '';
  return (
    <Title
      {...props}
      ref={title}
      style={roomInAnyFont(props.children)}
      className={`${font} ${PAGE_TITLE}${size}`}
    />
  );
}

export function LongPageTitle({children}: {children: string}) {
  const title = useRef<HTMLHeadingElement>(null);
  const font = useTitleFont(title);
  const {scale, copy} = useLineFit(children);
  return (
    <h1 ref={title} className={`${font} ${PAGE_TITLE} relative min-w-0 flex-1`}>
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
