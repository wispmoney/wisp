import {Link} from '@tanstack/react-router';
import {ChevronLeft} from 'lucide-react';
import type {ComponentProps} from 'react';

import {PhoneSubPageBar} from './phone-sub-page-bar';

type Back = ComponentProps<typeof PhoneSubPageBar>['back'];

export function SubPageBackLink({back, title}: {back: Back; title?: string}) {
  return (
    <>
      <PhoneSubPageBar back={back} title={title} />
      <Link
        to={back.to}
        search={back.search}
        activeOptions={{exact: true}}
        className='-mt-2.5 -ml-2.5 flex h-11 w-fit items-center gap-1 rounded-md pr-2.5 pl-1.5 text-body text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-md:hidden'
      >
        <ChevronLeft className='size-4' aria-hidden='true' />
        {back.label}
      </Link>
    </>
  );
}
