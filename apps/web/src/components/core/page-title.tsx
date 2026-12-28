import {type ComponentProps, useImperativeHandle, useRef} from 'react';

import {useTitleFont} from './use-title-font';

export function PageTitle({
  as: Title = 'h1',
  ref,
  ...props
}: Omit<ComponentProps<'h1'>, 'className'> & {as?: 'h1' | 'h2'}) {
  const title = useRef<HTMLHeadingElement>(null);
  useImperativeHandle(ref, () => title.current!, []);
  const font = useTitleFont(title);
  return (
    <Title
      {...props}
      ref={title}
      className={`${font} grid min-h-control content-center pt-display-top text-title text-[length:var(--text-title-fit)] text-ink outline-none`}
    />
  );
}
