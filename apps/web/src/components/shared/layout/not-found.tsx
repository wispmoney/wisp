import {useLocation} from '@tanstack/react-router';
import {Compass} from 'lucide-react';

import {ButtonLink} from '@/components/core/button';

import {PageMessage} from './page-message';

export function NotFound() {
  const {pathname} = useLocation();
  return (
    <PageMessage
      icon={<Compass />}
      title="This page doesn't exist"
      detail='The link may be old or mistyped.'
      note={`404 · ${pathname}`}
      action={
        <ButtonLink to='/' width='content'>
          Back to Home
        </ButtonLink>
      }
    />
  );
}
