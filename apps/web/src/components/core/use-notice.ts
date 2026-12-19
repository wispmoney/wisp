import {Toast} from '@base-ui/react/toast';

export function useNotice() {
  const {add} = Toast.useToastManager();
  return (text: string, undo?: () => void) =>
    add({title: text, actionProps: undo ? {children: 'Undo', onClick: undo} : undefined});
}
