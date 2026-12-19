import {Slot} from '@radix-ui/react-slot';
import * as React from 'react';

import {cn} from '@/utils/cn';

const SIDEBAR_MENU_BUTTON =
  'peer/menu-button flex h-8 w-full items-center gap-2.5 overflow-hidden rounded-md border border-transparent px-2.25 text-left text-body-small font-medium text-muted-foreground transition-colors hover:wash-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-disabled:pointer-events-none data-[active=true]:border-sidebar-border data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground motion-reduce:transition-none pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0';

const SidebarMenuButton = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> & {
    asChild?: boolean;
    isActive?: boolean;
    /** On a muted panel beside white content, light lifts the active item onto the content's white. */
    lifted?: boolean;
    /** Ends something, such as Log out. */
    destructive?: boolean;
  }
>(
  (
    {asChild = false, isActive = false, lifted = false, destructive = false, className, ...props},
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';

    return (
      <Comp
        ref={ref}
        data-sidebar='menu-button'
        data-active={isActive}
        className={cn(
          SIDEBAR_MENU_BUTTON,
          lifted &&
            'data-[active=true]:bg-popover data-[active=true]:text-foreground dark:data-[active=true]:bg-sidebar-accent',
          destructive && 'text-destructive hover:text-destructive',
          className,
        )}
        {...props}
      />
    );
  },
);
SidebarMenuButton.displayName = 'SidebarMenuButton';

export {SidebarMenuButton};
