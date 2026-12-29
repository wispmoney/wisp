import {useRef, useState} from 'react';

import {useCloseTask} from '@/features/banking/api/closed-tasks';

import {useCloseReminderStep} from '../api/use-close-reminder-step';
import {type Task, taskKey} from '../utils/tasks';

export function useClosing() {
  const closeTask = useCloseTask();
  const closeReminder = useCloseReminderStep();
  const isFocusLeft = useRef<() => boolean>(() => true);
  const [back, setBack] = useState<string | null>(null);
  return {
    back,
    close: (task: Task) => {
      isFocusLeft.current = () => true;
      setBack(null);
      const onFailed = () => {
        if (isFocusLeft.current()) setBack(taskKey(task));
      };
      if (task.open) closeTask(task.open, onFailed);
      else closeReminder(onFailed);
    },
    onLanded: (landed: HTMLElement | undefined) => {
      isFocusLeft.current = () => landed?.matches(':focus') ?? false;
    },
  };
}
