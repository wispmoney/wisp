import {
  queryOptions,
  skipToken,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  BankTransactionReviewCounts,
  ClosedTask,
  ClosedTaskList,
  ClosedTaskRequest,
} from '@wisp/contracts';
import {useMemo} from 'react';

import {notice} from '@/components/core/notice';
import {useNow} from '@/hooks/use-now';
import {api, wasToasted} from '@/utils/api';
import {type HttpError} from '@/utils/request-errors';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {type OpenTask, isSameTask, isTaskClosed, waitingTask} from '../utils/closed-tasks';
import {bankQueryKeys} from './query-keys';

const CLOSED_TASKS_KEY = bankQueryKeys.closedTasks;
const CLOSE_KEY = [...CLOSED_TASKS_KEY, 'close'] as const;
const SAVED_WITHOUT_LIST_KEY = [...CLOSED_TASKS_KEY, 'saved-without-list'] as const;

type Closing = {task: ClosedTaskRequest; closedAt: string};

const closedTasksQueryOptions = queryOptions({
  queryKey: CLOSED_TASKS_KEY,
  queryFn: async () => (await api.get<ClosedTaskList>('/closed-tasks')).tasks,
});

const savedWithoutListQueryOptions = queryOptions<ClosedTask[]>({
  queryKey: SAVED_WITHOUT_LIST_KEY,
  queryFn: skipToken,
});

const withClosed = (tasks: ClosedTask[], closed: ClosedTask) => [
  closed,
  ...tasks.filter((task) => !isSameTask(task, closed)),
];

export function useClosedTasks() {
  const {data, isPlaceholderData, isError, error, fetchStatus, refetch} =
    useQuery(closedTasksQueryOptions);
  const {data: savedWithoutList} = useQuery(savedWithoutListQueryOptions);
  const closing = useMutationState({
    filters: {mutationKey: CLOSE_KEY, status: 'pending'},
    select: ({state}): ClosedTask => {
      const {task, closedAt} = state.variables as Closing;
      return {...task, closedAt};
    },
  });
  const closedTasks = useMemo(() => data && [...closing, ...data], [closing, data]);
  return {
    data: closedTasks,
    closedHere: closedTasks ?? [...closing, ...(savedWithoutList ?? [])],
    closing,
    isPlaceholderData,
    isError,
    error,
    fetchStatus,
    refetch,
  };
}

function requestOf(task: OpenTask): ClosedTaskRequest {
  if (task.kind === 'waiting') return {kind: task.kind, last: task.last};
  if (task.kind !== 'statement') return task;
  const {kind, bankAccountId, coveredThrough} = task;
  return {kind, bankAccountId, coveredThrough};
}

export function useCloseTask() {
  const queryClient = useQueryClient();
  const writes = useWritesTo<ClosedTask>([{queryKey: CLOSED_TASKS_KEY}], {
    stores: (closed) => {
      const list = queryClient.getQueryData<ClosedTask[]>(CLOSED_TASKS_KEY);
      queryClient.setQueryData<ClosedTask[]>(
        list ? CLOSED_TASKS_KEY : SAVED_WITHOUT_LIST_KEY,
        (tasks = []) => withClosed(tasks, closed),
      );
    },
  });
  const {mutate} = useMutation({
    ...writes,
    mutationKey: CLOSE_KEY,
    meta: {savesChange: true},
    mutationFn: ({task}: Closing) => api.put<ClosedTask>('/closed-tasks', task),
    onError: (error: HttpError, sent, before) => {
      writes.onError(error, sent, before);
      if (!wasToasted(error)) notice.failure("Couldn't close the task. Try again.");
    },
  });
  return (task: OpenTask, onFailed?: () => void) =>
    mutate({task: requestOf(task), closedAt: new Date().toISOString()}, {onError: onFailed});
}

export function useWaitingTask(counts: BankTransactionReviewCounts | undefined) {
  const closedTasks = useClosedTasks();
  const now = useNow();
  const task = counts ? waitingTask(counts) : null;
  return {
    task,
    isClosed: task !== null && isTaskClosed(task, closedTasks.closedHere, now),
    isClosing: task !== null && isTaskClosed(task, closedTasks.closing, now),
    isAnswered:
      closedTasks.data !== undefined || closedTasks.isError || closedTasks.fetchStatus === 'paused',
  };
}
