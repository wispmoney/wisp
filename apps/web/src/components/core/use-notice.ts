import {Toast} from '@base-ui/react/toast';

export type NoticeAction = {label: string; run: () => unknown};

export function useNotice() {
  const {add, close, update} = Toast.useToastManager();
  return (text: string, action?: NoticeAction) => {
    const press = async () => {
      update(id, {type: 'loading'});
      await action?.run();
      close(id);
    };
    const id = add({
      title: text,
      actionProps: action && {children: action.label, onClick: () => void press()},
    });
    return {close: () => close(id)};
  };
}
