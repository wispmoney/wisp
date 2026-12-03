import {type DialogProps} from '@radix-ui/react-dialog';
import {Command as CommandPrimitive} from 'cmdk';
import {Search} from 'lucide-react';
import * as React from 'react';

import {cn} from '@/utils/cn';
import {selectionHaptic} from '@/utils/haptics';

import {Dialog, DialogContent} from './dialog';

const ARROW_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp']);

const Command = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive>
>(({className, onKeyDown, onPointerMove, ...props}, ref) => {
  // An outline on the first match at every open reads as a stray focus ring, so it waits for the arrow keys.
  const [arrowed, setArrowed] = React.useState(false);
  return (
    <CommandPrimitive
      ref={ref}
      data-arrowed={arrowed || undefined}
      className={cn(
        'group/command flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground',
        className,
      )}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        setArrowed(ARROW_KEYS.has(event.key));
      }}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        setArrowed(false);
      }}
      {...props}
    />
  );
});
Command.displayName = CommandPrimitive.displayName;

const CommandDialog = ({children, ...props}: DialogProps) => {
  return (
    <Dialog {...props}>
      <DialogContent ownScroll className='overflow-hidden p-0 shadow-lg'>
        <Command className='[&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5 **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground **:[[cmdk-group]]:px-2 **:[[cmdk-input]]:h-12 **:[[cmdk-item]]:px-2 **:[[cmdk-item]]:py-3'>
          {children}
        </Command>
      </DialogContent>
    </Dialog>
  );
};

const CommandInput = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Input>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input>
>(({className, ...props}, ref) => (
  // eslint-disable-next-line react/no-unknown-property -- cmdk styles its input wrapper by this attribute
  <div className='flex items-center border-b px-3' cmdk-input-wrapper=''>
    <Search className='mr-2 h-4 w-4 shrink-0 opacity-50' />
    <CommandPrimitive.Input
      ref={ref}
      className={cn(
        'flex h-11 w-full rounded-md bg-transparent py-3 text-body outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 max-sm:text-base pointer-coarse:text-base',
        className,
      )}
      {...props}
    />
  </div>
));

CommandInput.displayName = CommandPrimitive.Input.displayName;

const CommandList = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.List>
>(({className, ...props}, ref) => (
  <CommandPrimitive.List
    ref={ref}
    className={cn('max-h-75 overflow-x-hidden overflow-y-auto', className)}
    {...props}
  />
));

CommandList.displayName = CommandPrimitive.List.displayName;

const CommandEmpty = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Empty>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty>
>((props, ref) => (
  <CommandPrimitive.Empty ref={ref} className='py-6 text-center text-body' {...props} />
));

CommandEmpty.displayName = CommandPrimitive.Empty.displayName;

const CommandGroup = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Group>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group>
>(({className, ...props}, ref) => (
  <CommandPrimitive.Group
    ref={ref}
    className={cn(
      'overflow-hidden p-1 text-foreground **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:text-body-small **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground',
      className,
    )}
    {...props}
  />
));

CommandGroup.displayName = CommandPrimitive.Group.displayName;

const CommandSeparator = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Separator>
>(({className, ...props}, ref) => (
  <CommandPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 h-px bg-border', className)}
    {...props}
  />
));
CommandSeparator.displayName = CommandPrimitive.Separator.displayName;

const CommandItem = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item> & {
    /** A ticked item of a several-choice list sits on the selection wash, darker under the highlight. */
    checked?: boolean;
    /** The chosen item of a single-choice list also carries the Midnight edge. */
    picked?: boolean;
  }
>(({className, checked, picked, onClickCapture, onSelect, ...props}, ref) => {
  const sourceRef = React.useRef('');
  return (
    <CommandPrimitive.Item
      ref={ref}
      data-checked={checked || picked || undefined}
      data-picked={picked || undefined}
      // A mouse moves the highlight. On touch it shows only while the search has focus, where arrow keys move it.
      className={cn(
        'relative flex cursor-pointer touch-manipulation items-center gap-2 rounded-sm px-2 py-1.5 text-body select-none active:wash-selection data-checked:wash-selection data-picked:selected-edge data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 group-has-[[cmdk-input]:focus]/command:data-[selected=true]:wash-hover group-has-[[cmdk-input]:focus]/command:data-[selected=true]:text-accent-foreground group-data-arrowed/command:data-[selected=true]:outline-2 group-data-arrowed/command:data-[selected=true]:-outline-offset-2 group-data-arrowed/command:data-[selected=true]:outline-ring data-checked:group-has-[[cmdk-input]:focus]/command:data-[selected=true]:wash-selection-hover max-sm:min-h-11 pointer-coarse:min-h-11 pointer-fine:data-[selected=true]:wash-hover pointer-fine:data-[selected=true]:text-accent-foreground data-checked:pointer-fine:data-[selected=true]:wash-selection-hover [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
      onClickCapture={(event) => {
        onClickCapture?.(event);
        sourceRef.current =
          !event.defaultPrevented &&
          'pointerType' in event.nativeEvent &&
          event.nativeEvent.pointerType === 'touch'
            ? 'touch'
            : '';
      }}
      onSelect={(value) => {
        const pointerType = sourceRef.current;
        sourceRef.current = '';
        if (!props.disabled) selectionHaptic(pointerType);
        onSelect?.(value);
      }}
    />
  );
});

CommandItem.displayName = CommandPrimitive.Item.displayName;

const CommandShortcut = ({className, ...props}: React.HTMLAttributes<HTMLSpanElement>) => {
  return (
    <span
      className={cn('ml-auto text-body-small tracking-widest text-muted-foreground', className)}
      {...props}
    />
  );
};
CommandShortcut.displayName = 'CommandShortcut';

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
};
