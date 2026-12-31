import {ArrowLeft, ArrowRight} from 'lucide-react';
import type {ComponentProps} from 'react';

import {TextLink} from '@/components/core/button';

type NamedLinkProps = Omit<ComponentProps<typeof TextLink>, 'children'> & {name: string};

export const PlainLink = ({name, ...link}: NamedLinkProps) => <TextLink {...link}>{name}</TextLink>;

export const ReadMore = ({name, ...link}: NamedLinkProps) => (
  <TextLink trailingIcon={<ArrowRight aria-hidden />} {...link}>
    {name}
  </TextLink>
);

export const GoBack = ({name, ...link}: NamedLinkProps) => (
  <TextLink icon={<ArrowLeft aria-hidden />} {...link}>
    {name}
  </TextLink>
);
