import {ListTodo} from 'lucide-react';
import {useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {IconButton} from '@/components/core/icon-button';
import {Layer} from '@/components/core/layer';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {BoneGrid} from '@/components/core/row-bones';
import {TaskRow} from '@/components/core/task-row';
import {UrgentDot} from '@/components/core/urgent-dot';
import {LoadingLabel} from '@/components/shared/loading';
import {useAddData} from '@/features/add-data/use-add-data';
import {useInstallSteps} from '@/features/install/components/use-install-steps';
import {useInstallWay} from '@/features/install/use-install';

import {useTasks} from '../api/use-tasks';
import {type TaskActions, TaskList} from './task-list';

const LOADING_ROWS = 3;

export function ToDoButton() {
  const todo = useTasks();
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const {openImport} = useAddData();
  const way = useInstallWay();
  const {press, steps} = useInstallSteps(way);
  const urgent = todo.urgent.length;
  const count = todo.tasks?.length ?? urgent;
  const close = () => setOpen(false);
  const pressFromButton = () => {
    if (way !== 'prompt') close();
    press?.onClick({currentTarget: button.current!});
  };
  const actions: TaskActions = {
    onLeave: close,
    onImport: () => {
      close();
      openImport({currentTarget: button.current});
    },
    installPress: press && {...press, onClick: pressFromButton},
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
        onClick={() => setOpen(!isOpen)}
      />
      <Layer open={isOpen} title='To do' opener={() => button.current} roomy onClose={close}>
        <ToDoBody {...todo} actions={actions} />
      </Layer>
      {steps}
    </>
  );
}

function ToDoBody({
  tasks,
  failure,
  remindersFailure,
  actions,
}: ReturnType<typeof useTasks> & {actions: TaskActions}) {
  if (!tasks)
    return failure ? (
      <HoldRoom room={[<TaskBones key='tasks' />]}>
        <FailedLoad title="Couldn't load what to do" failure={failure} />
      </HoldRoom>
    ) : (
      <div aria-busy>
        <LoadingLabel>Loading what to do</LoadingLabel>
        <TaskBones />
      </div>
    );
  return (
    <>
      {tasks.length > 0 && <TaskList tasks={tasks} {...actions} />}
      {tasks.length === 0 && !remindersFailure && (
        <p className='py-5 font-text text-copy text-ink-quiet'>Nothing to do</p>
      )}
      {remindersFailure && (
        <div className='pt-2'>
          <FailedLoad title="Couldn't check for new statements" failure={remindersFailure} />
        </div>
      )}
    </>
  );
}

function TaskBones() {
  return (
    <BoneGrid count={LOADING_ROWS}>
      {() => (
        <TaskRow
          icon={<LineBone className='size-mark' />}
          title={<WordBone words='30 uncategorized transactions' />}
          detail={<WordBone words='Choose their categories' />}
          action={{label: 'Categorize', isBone: true}}
        />
      )}
    </BoneGrid>
  );
}
