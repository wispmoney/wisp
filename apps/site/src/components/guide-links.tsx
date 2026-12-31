import {ArrowLeft, ExternalLink} from 'lucide-react';

import {TextLink} from '@/components/core/button';

type GuideLinkProps = {to: string; name: string};

export const BackTo = ({to, name}: GuideLinkProps) => (
  <TextLink to={to} icon={<ArrowLeft aria-hidden />}>
    {name}
  </TextLink>
);

export const OtherSite = ({to, name}: GuideLinkProps) => (
  <TextLink href={to} target='_blank' rel='noreferrer' trailingIcon={<ExternalLink aria-hidden />}>
    {name}
  </TextLink>
);

export const ToFinder = ({name}: Pick<GuideLinkProps, 'name'>) => (
  <TextLink to='/guides#finder'>{name}</TextLink>
);
