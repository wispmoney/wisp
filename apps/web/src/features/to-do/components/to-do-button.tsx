import {ListTodo} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {IconButton} from '@/components/core/icon-button';
import {notice} from '@/components/core/notice';
import {UrgentDot} from '@/components/core/urgent-dot';

import {useTasks} from '../api/use-tasks';

const AFTER_FIRST_VIEW_MS = 1000;

const loadPanel = () => import('./to-do-panel');
const preloadPanel = () => void loadPanel().catch(() => undefined);

type Panel = Awaited<ReturnType<typeof loadPanel>>['ToDoPanel'];

export function ToDoButton() {
  const todo = useTasks();
  const button = useRef<HTMLButtonElement>(null);
  const [isAsked, setAsked] = useState(false);
  const [Panel, setPanel] = useState<Panel>();
  const isOpen = isAsked && Panel !== undefined;
  const urgent = todo.urgent.length;
  const count = todo.tasks?.length ?? urgent;
  useEffect(() => {
    const timer = window.setTimeout(preloadPanel, AFTER_FIRST_VIEW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const close = () => setAsked(false);
  const press = async () => {
    setAsked(!isAsked);
    if (isAsked || Panel) return;
    try {
      const {ToDoPanel} = await loadPanel();
      setPanel(() => ToDoPanel);
    } catch {
      close();
      notice.failure("Couldn't open To do", {
        description: 'Reload the page and try again.',
        id: 'to-do-failed',
      });
    }
  };
  return (
    <>
      <IconButton
        ref={button}
        label={['To do', count > 0 && `${count} open`, urgent > 0 && `${urgent} urgent`]
          .filter(Boolean)
          .join(', ')}
        icon={<ListTodo aria-hidden />}
        mark={urgent > 0 && <UrgentDot />}
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        data-opener-part='to-do'
        data-report-opener='open'
        onPointerEnter={preloadPanel}
        onFocus={preloadPanel}
        onBlur={isOpen ? undefined : close}
        onClick={() => void press()}
      />
      {Panel && <Panel {...todo} open={isOpen} opener={() => button.current} onClose={close} />}
    </>
  );
}
