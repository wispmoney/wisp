import {SquareCheck} from 'lucide-react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {Layer} from '@/components/core/layer';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {BoneGrid} from '@/components/core/row-bones';
import {StateBlock} from '@/components/core/state-block';
import {TaskRow} from '@/components/core/task-row';
import {LoadingLabel} from '@/components/shared/loading';
import {useAddData} from '@/features/add-data/use-add-data';
import {useInstallSteps} from '@/features/install/components/use-install-steps';
import {useInstallWay} from '@/features/install/use-install';

import type {useTasks} from '../api/use-tasks';
import {useClosing} from '../hooks/use-closing';
import {type TaskActions, TaskList} from './task-list';

const LOADING_ROWS = 3;

export function ToDoPanel({
  open,
  opener,
  onClose,
  ...todo
}: ReturnType<typeof useTasks> & {
  open: boolean;
  opener: () => HTMLButtonElement | null;
  onClose: () => void;
}) {
  const {openImport} = useAddData();
  const way = useInstallWay();
  const {press, steps} = useInstallSteps(way);
  const pressFromButton = () => {
    if (way !== 'prompt') onClose();
    press?.onClick({currentTarget: opener()!});
  };
  const actions: TaskActions = {
    onLeave: onClose,
    onImport: () => {
      onClose();
      openImport({currentTarget: opener()});
    },
    installPress: press && {...press, onClick: pressFromButton},
  };
  return (
    <>
      <Layer open={open} title='To do' opener={opener} roomy onClose={onClose}>
        <ToDoBody {...todo} actions={actions} />
      </Layer>
      {steps}
    </>
  );
}

function ToDoBody({
  tasks,
  total,
  failure,
  remindersFailure,
  actions,
}: ReturnType<typeof useTasks> & {actions: TaskActions}) {
  const closing = useClosing();
  const isEmptyUncounted = tasks?.length === 0 && total === undefined && !remindersFailure;
  if (!tasks || isEmptyUncounted)
    return failure ? (
      <HoldRoom room={[<TaskBones key='tasks' />]}>
        <FailedLoad title="Couldn't load what to do" failure={failure} />
      </HoldRoom>
    ) : (
      <div aria-busy data-ends-in-rows>
        <LoadingLabel>Loading what to do</LoadingLabel>
        <TaskBones />
      </div>
    );
  return (
    <>
      {tasks.length > 0 && (
        <div data-ends-in-rows={remindersFailure ? undefined : ''}>
          <TaskList tasks={tasks} closing={closing} {...actions} />
        </div>
      )}
      {tasks.length === 0 && !remindersFailure && (
        <StateBlock
          icon={<SquareCheck />}
          title='Nothing to do'
          detail='Banks to reconnect, statements to import and transactions to categorize show up here.'
        />
      )}
      {remindersFailure && (
        <div className='pt-2'>
          <FailedLoad title="Couldn't check your last imports" failure={remindersFailure} />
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
