import type {ComponentProps, ReactNode} from 'react';

import {
  DrawerContent,
  DrawerCornerClose,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import {cn} from '@/utils/cn';

type PickerSheetContentProps = Omit<ComponentProps<typeof DrawerContent>, 'title' | 'className'> & {
  title: ReactNode;
  description: string;
  onPaper?: boolean;
};

export function PickerSheetContent({
  title,
  description,
  onPaper = false,
  children,
  ...props
}: PickerSheetContentProps) {
  return (
    <DrawerContent
      {...props}
      className={cn(
        'gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)]',
        onPaper && 'bg-paper',
      )}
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
