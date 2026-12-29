import {SquareCheck} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {IconButton} from '@/components/core/icon-button';
import {notice} from '@/components/core/notice';
import {UrgentDot} from '@/components/core/urgent-dot';
import {strongestTone} from '@/features/banking/utils/account-freshness';
import {useLateOpening} from '@/hooks/use-late-opening';

import {useTasks} from '../api/use-tasks';
import {taskTone} from '../utils/tasks';

const AFTER_FIRST_VIEW_MS = 1000;

const loadPanel = () => import('./to-do-panel');
const preloadPanel = () => void loadPanel().catch(() => undefined);

type Panel = Awaited<ReturnType<typeof loadPanel>>['ToDoPanel'];

export function ToDoButton() {
  const todo = useTasks();
  const button = useRef<HTMLButtonElement>(null);
  const opening = useLateOpening(button);
  const [isOpen, setOpen] = useState(false);
  const [Panel, setPanel] = useState<Panel>();
  const urgent = todo.urgent.length;
  const count = todo.tasks?.length ?? (todo.failure ? urgent : 0);
  useEffect(() => {
    const timer = window.setTimeout(preloadPanel, AFTER_FIRST_VIEW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const close = () => setOpen(false);
  const press = async () => {
    if (Panel) return setOpen(!isOpen);
    if (opening.isWaiting()) return opening.cancel();
    const isWanted = opening.start();
    try {
      const {ToDoPanel} = await loadPanel();
      if (!isWanted()) return;
      setPanel(() => ToDoPanel);
      setOpen(true);
    } catch {
      if (!isWanted()) return;
      notice.failure("Couldn't open To do", {
        description: 'Reload the page and try again.',
        id: 'to-do-failed',
      });
    }
    opening.cancel();
  };
  return (
    <>
      <IconButton
        ref={button}
        label={['To do', count > 0 && `${count} open`, urgent > 0 && `${urgent} urgent`]
          .filter(Boolean)
          .join(', ')}
        icon={<SquareCheck aria-hidden />}
        mark={urgent > 0 && <UrgentDot tone={strongestTone(todo.urgent.map(taskTone))} />}
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        data-opener-part='to-do'
        data-report-opener='open'
        onPointerEnter={preloadPanel}
        onFocus={preloadPanel}
        onClick={() => void press()}
      />
      {Panel && <Panel {...todo} open={isOpen} opener={() => button.current} onClose={close} />}
    </>
  );
}
