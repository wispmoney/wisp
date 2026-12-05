import {Link} from '@tanstack/react-router';
import {ChevronLeft} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';

import {PhoneSubPageBar} from './phone-sub-page-bar';

type Back = Extract<ComponentProps<typeof PhoneSubPageBar>['back'], {to: string}>;

/**
 * A sub-page's way back to its parent: the phone header's back button, and above the title on wider screens a link
 * named for the parent. `title` and `centre` go to the phone header.
 */
export function SubPageBackLink({
  back,
  title,
  centre,
}: {
  back: Back;
  title?: string;
  centre?: ReactNode;
}) {
  return (
    <>
      <PhoneSubPageBar back={back} title={title} centre={centre} />
      {/* Overhangs the title's row above it, so the title sits close to where every page's does. */}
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
