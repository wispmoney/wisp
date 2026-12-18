import type {ComponentProps, ReactNode} from 'react';

import {
  DrawerContent,
  DrawerCornerClose,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';

type PickerSheetContentProps = Omit<ComponentProps<typeof DrawerContent>, 'title' | 'className'> & {
  title: ReactNode;
  description: string;
};

export function PickerSheetContent({
  title,
  description,
  children,
  ...props
}: PickerSheetContentProps) {
  return (
    <DrawerContent
      {...props}
      className='gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)]'
    >
      <DrawerHeader className='relative flex h-14 shrink-0 flex-row items-center border-b px-4 py-0 pr-14 text-left'>
        <DrawerTitle>{title}</DrawerTitle>
        <DrawerDescription className='sr-only'>{description}</DrawerDescription>
        <DrawerCornerClose />
      </DrawerHeader>
      {children}
    </DrawerContent>
  );
}
