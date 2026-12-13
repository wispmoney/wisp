/* eslint-disable react-refresh/only-export-components -- shadcn/ui exports the sidebar hook next to its components */
import {Slot} from '@radix-ui/react-slot';
import {PanelLeft} from 'lucide-react';
import * as React from 'react';

import {Button} from '@/components/ui/button';
import {ScrollArea} from '@/components/ui/scroll-area';
import {
  Tooltip,
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {cn} from '@/utils/cn';
import {PAGE_END_INSET} from '@/utils/page-scroller';

const SIDEBAR_STORAGE_KEY = 'wisp-sidebar-collapsed';
const SIDEBAR_WIDTH = '13.5rem';
const SIDEBAR_WIDTH_ICON = '3.5rem';
const SIDEBAR_KEYBOARD_SHORTCUT = 'b';

type SidebarContextProps = {
  state: 'expanded' | 'collapsed';
  open: boolean;
  wide: boolean;
  setOpen: (open: boolean) => void;
  toggleSidebar: () => void;
};

const SidebarContext = React.createContext<SidebarContextProps | null>(null);

function useSidebar() {
  const context = React.useContext(SidebarContext);
  if (!context) {
    throw new Error('useSidebar must be used within a SidebarProvider.');
  }

  return context;
}

/** Below this width the page needs the room, so the sidebar shows only its icons. */
const SIDEBAR_WIDE_QUERY = '(min-width: 1024px)';

const subscribeWide = (onChange: () => void) => {
  const query = matchMedia(SIDEBAR_WIDE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const isWide = () => matchMedia(SIDEBAR_WIDE_QUERY).matches;

/** Whether this device last left the sidebar collapsed. Storage can be unavailable, so it falls back to open. */
function readOpen() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) !== 'true';
  } catch {
    return true;
  }
}

function saveOpen(open: boolean) {
  try {
    if (open) window.localStorage.removeItem(SIDEBAR_STORAGE_KEY);
    else window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'true');
  } catch {
    /* The choice holds for this visit only. */
  }
}

const SidebarProvider = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({className, style, children, ...props}, ref) => {
    const [chosen, setOpenState] = React.useState(readOpen);
    const wide = React.useSyncExternalStore(subscribeWide, isWide);
    const open = chosen && wide;
    const setOpen = React.useCallback((value: boolean) => {
      setOpenState(value);
      saveOpen(value);
    }, []);
    const toggleSidebar = React.useCallback(() => {
      if (wide) setOpen(!open);
    }, [wide, open, setOpen]);

    React.useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
        if (wide && event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          toggleSidebar();
        }
      };

      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [wide, toggleSidebar]);

    const state = open ? 'expanded' : 'collapsed';
    const contextValue = React.useMemo<SidebarContextProps>(
      () => ({state, open, wide, setOpen, toggleSidebar}),
      [state, open, wide, setOpen, toggleSidebar],
    );

    return (
      <SidebarContext.Provider value={contextValue}>
        <TooltipProvider delayDuration={0}>
          <div
            style={
              {
                '--sidebar-width': SIDEBAR_WIDTH,
                '--sidebar-width-icon': SIDEBAR_WIDTH_ICON,
                ...style,
              } as React.CSSProperties
            }
            className={cn('group/sidebar-wrapper flex min-h-svh w-full', className)}
            ref={ref}
            {...props}
          >
            {children}
          </div>
        </TooltipProvider>
      </SidebarContext.Provider>
    );
  },
);
SidebarProvider.displayName = 'SidebarProvider';

const Sidebar = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({className, children, ...props}, ref) => {
    const {state} = useSidebar();

    return (
      <div
        ref={ref}
        className='group peer hidden text-sidebar-foreground md:block'
        data-state={state}
        data-collapsible={state === 'collapsed' ? 'icon' : ''}
      >
        {/* Holds the sidebar's width in the page's flow, under the fixed sidebar. */}
        <div className='relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-out group-data-[collapsible=icon]:w-(--sidebar-width-icon) motion-reduce:transition-none' />
        <div
          className={cn(
            'fixed inset-y-0 left-0 z-10 hidden h-svh w-(--sidebar-width) transition-[width] duration-200 ease-out group-data-[collapsible=icon]:w-(--sidebar-width-icon) motion-reduce:transition-none md:flex',
            className,
          )}
          {...props}
        >
          <div data-sidebar='sidebar' className='flex h-full w-full flex-col bg-sidebar'>
            {children}
          </div>
        </div>
      </div>
    );
  },
);
Sidebar.displayName = 'Sidebar';

/** Collapses the open sidebar, at the right of its header row. */
const SidebarTrigger = React.forwardRef<
  React.ElementRef<typeof Button>,
  React.ComponentProps<typeof Button>
>(({className, onClick, ...props}, ref) => {
  const {toggleSidebar, open, wide} = useSidebar();
  if (!wide || !open) return null;

  return (
    <Button
      ref={ref}
      data-sidebar='trigger'
      variant='ghost'
      size='icon'
      aria-expanded
      aria-label='Collapse sidebar'
      className={cn('text-muted-foreground', className)}
      onClick={(event) => {
        onClick?.(event);
        toggleSidebar();
      }}
      {...props}
    >
      <PanelLeft />
    </Button>
  );
});
SidebarTrigger.displayName = 'SidebarTrigger';

/**
 * Collapsed, the header's mark is what expands the sidebar: it shows its children, and the expand icon in their place
 * while hovered or focused.
 */
function SidebarExpand({children}: {children: React.ReactNode}) {
  const {toggleSidebar} = useSidebar();
  return (
    <button
      type='button'
      data-sidebar='expand'
      aria-expanded={false}
      aria-label='Expand sidebar'
      onClick={toggleSidebar}
      className='group/expand grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:wash-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none pointer-coarse:size-11'
    >
      <span className='contents group-hover/expand:hidden group-focus-visible/expand:hidden'>
        {children}
      </span>
      <PanelLeft
        aria-hidden='true'
        className='hidden size-4 group-hover/expand:block group-focus-visible/expand:block'
      />
    </button>
  );
}

/** A labelled button in the sidebar's header, its icon in line with the items' icons, open or collapsed. */
const SidebarAction = React.forwardRef<
  React.ElementRef<typeof Button>,
  React.ComponentProps<typeof Button>
>(({className, ...props}, ref) => (
  <Button
    ref={ref}
    data-sidebar='action'
    className={cn(
      'justify-start px-2.5 pointer-coarse:group-data-[collapsible=icon]:px-3.5',
      className,
    )}
    {...props}
  />
));
SidebarAction.displayName = 'SidebarAction';

// `--color-background` is overridden rather than `--background`: custom properties resolve where they are declared
// (`:root`), so only the Tailwind colour name reaches the utilities inside the card.
// Phones have no card: below md it is the frame between the top of the screen and the tab bar, whose 3.5rem row,
// 1px border and safe area it leaves free. `top` and `bottom` stay put while the page scrolls between them.
// The viewport is relative so what is placed in it moves with the page. Radix wraps the page in a display:table div
// that grows to its widest line; `block` keeps it at the card's width. Phones let overscroll through, so pulling down
// at the top still reloads in the browser.
const SidebarInset = React.forwardRef<
  HTMLElement,
  React.ComponentProps<'main'> & {top?: React.ReactNode; bottom?: React.ReactNode}
>(({className, children, top, bottom, ...props}, ref) => {
  return (
    <main
      ref={ref}
      data-sidebar='inset'
      className={cn(
        'relative flex w-full min-w-0 flex-1 flex-col bg-background',
        'max-md:h-[calc(100dvh-(--spacing(14))-1px-env(safe-area-inset-bottom))] max-md:flex-none max-md:overflow-hidden',
        'md:my-2 md:mr-2 md:h-[calc(100svh-(--spacing(4)))] md:overflow-hidden md:rounded-lg md:border md:[--color-background:var(--color-content)]',
        'transition-[margin] duration-200 ease-out motion-reduce:transition-none md:has-data-details-rail:mr-84 xl:has-data-details-rail:mr-108',
        className,
      )}
      {...props}
    >
      {top}
      <ScrollArea
        type='auto'
        className='min-h-0 flex-1 [&>[data-radix-scroll-area-viewport]>div]:block!'
        viewportProps={{
          'data-page-scroller': '',
          className: 'relative overscroll-contain max-md:overscroll-auto',
        }}
        // Above the page's sticky bars, so they never cover the bar or its thumb.
        scrollbarProps={{
          className: 'z-30',
          style: {
            bottom: `calc(var(--radix-scroll-area-corner-height) + var(${PAGE_END_INSET}, 0px))`,
          },
        }}
      >
        {children}
      </ScrollArea>
      {bottom}
    </main>
  );
});
SidebarInset.displayName = 'SidebarInset';

/**
 * Collapsed, the controls sit in a 36px column with 10px either side, each icon where it is open. A touch screen's
 * 44px targets take 6px of that margin, so their icons stay where they are open.
 */
const COARSE_ICON_INSET = 'pointer-coarse:group-data-[collapsible=icon]:px-1.5';

const SidebarHeader = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({className, ...props}, ref) => {
    return (
      <div
        ref={ref}
        data-sidebar='header'
        className={cn('flex flex-col gap-3 px-2.5 pt-3 pb-2', COARSE_ICON_INSET, className)}
        {...props}
      />
    );
  },
);
SidebarHeader.displayName = 'SidebarHeader';

const SidebarFooter = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({className, ...props}, ref) => {
    return (
      <div
        ref={ref}
        data-sidebar='footer'
        className={cn('flex flex-col gap-2 px-2.5 pt-2 pb-3', COARSE_ICON_INSET, className)}
        {...props}
      />
    );
  },
);
SidebarFooter.displayName = 'SidebarFooter';

const SidebarContent = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({className, ...props}, ref) => {
    return (
      <ScrollArea
        type='auto'
        className='min-h-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:block!'
      >
        <div
          ref={ref}
          data-sidebar='content'
          className={cn('flex flex-col gap-2 px-2.5 pt-1', COARSE_ICON_INSET, className)}
          {...props}
        />
      </ScrollArea>
    );
  },
);
SidebarContent.displayName = 'SidebarContent';

const SidebarMenu = React.forwardRef<HTMLUListElement, React.ComponentProps<'ul'>>(
  ({className, ...props}, ref) => (
    <ul
      ref={ref}
      data-sidebar='menu'
      className={cn('flex w-full min-w-0 flex-col gap-1', className)}
      {...props}
    />
  ),
);
SidebarMenu.displayName = 'SidebarMenu';

const SidebarMenuItem = React.forwardRef<HTMLLIElement, React.ComponentProps<'li'>>(
  ({className, ...props}, ref) => (
    <li
      ref={ref}
      data-sidebar='menu-item'
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  ),
);
SidebarMenuItem.displayName = 'SidebarMenuItem';

const SIDEBAR_MENU_BUTTON =
  'peer/menu-button flex h-8 w-full items-center gap-2.5 overflow-hidden rounded-md border border-transparent px-2.25 text-left text-body-small font-medium text-muted-foreground transition-colors hover:wash-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-disabled:pointer-events-none data-[active=true]:border-sidebar-border data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground motion-reduce:transition-none pointer-coarse:min-h-11 pointer-coarse:group-data-[collapsible=icon]:justify-center pointer-coarse:group-data-[collapsible=icon]:px-0 [&>svg]:size-4 [&>svg]:shrink-0';

const SidebarMenuButton = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> & {
    asChild?: boolean;
    isActive?: boolean;
    /** On a muted panel beside white content, light lifts the active item onto the content's white. */
    lifted?: boolean;
    /** Ends something, such as Log out. */
    destructive?: boolean;
    tooltip?: string;
  }
>(
  (
    {
      asChild = false,
      isActive = false,
      lifted = false,
      destructive = false,
      tooltip,
      className,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';

    const button = (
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

    if (!tooltip) {
      return button;
    }

    return <SidebarTooltip label={tooltip}>{button}</SidebarTooltip>;
  },
);
SidebarMenuButton.displayName = 'SidebarMenuButton';

/** Names a sidebar control beside it while the sidebar is collapsed to icons. */
function SidebarTooltip({label, children}: {label: string; children: React.ReactElement}) {
  const {state} = useSidebar();
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      {/* Out of the sidebar's z-10 layer, so it shows over the content card's sticky bars. */}
      <TooltipPortal>
        <TooltipContent side='right' align='center' hidden={state !== 'collapsed'}>
          {label}
        </TooltipContent>
      </TooltipPortal>
    </Tooltip>
  );
}

export {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarExpand,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTooltip,
  SidebarTrigger,
  useSidebar,
};
