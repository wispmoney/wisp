import type {ComponentProps} from 'react';

export type LinkComponentProps<_Element extends 'a'> = ComponentProps<'a'> & {to?: string};

export const Link = ({to, href = to, ...props}: LinkComponentProps<'a'>) => (
  <a href={href} {...props} />
);
