import {Toast} from '@base-ui/react/toast';

type NoticeKind = 'plain' | 'failure' | 'warning' | 'waiting';

export type NoticeAction = {label: string; run: () => unknown};

type NoticeOptions = {
  id?: string;
  description?: string;
  action?: NoticeAction;
  stays?: boolean;
};

export type NoticeData = {
  kind: NoticeKind;
  action: NoticeAction | undefined;
  stays: boolean;
  raised: number;
};

export const noticeManager = Toast.createToastManager<NoticeData>();

let raised = 0;
const live = new Map<string, {text: string; raised: number}>();

const copyOf = (text: string) => [...live].find(([, notice]) => notice.text === text)?.[0];

type Raise = (title: string, options?: NoticeOptions) => string;

const raise =
  (kind: NoticeKind): Raise =>
  (title, {id, description, action, stays = false} = {}) => {
    const text = [kind, title, description, action && [action.label, id]].join('\n');
    const copy = kind === 'waiting' ? undefined : copyOf(text);
    if (id && copy && copy !== id) noticeManager.close(copy);
    raised += 1;
    const raisedId: string = noticeManager.add({
      id: id ?? copy,
      title,
      description,
      type: kind === 'waiting' ? 'loading' : undefined,
      timeout: 0,
      onRemove: () => void live.delete(raisedId),
      data: {kind, action, stays, raised},
    });
    live.set(raisedId, {text, raised});
    return raisedId;
  };

export const isReplaced = (id: string, since: number) => live.get(id)?.raised !== since;

export const notice = Object.assign(raise('plain'), {
  failure: raise('failure'),
  warning: raise('warning'),
  waiting: raise('waiting'),
  close: (id: string) => noticeManager.close(id),
});

export const isInNotices = (place: EventTarget | null) =>
  place instanceof Element && place.closest('[data-notices]') !== null;

export function keepOpenForNotices(event: {
  target: EventTarget | null;
  preventDefault: () => void;
}) {
  if (isInNotices(event.target)) event.preventDefault();
}

export function ignoresNotices<Details extends {event: Event; cancel: () => void}>(
  onOpenChange: (open: boolean, details: Details) => void,
) {
  return (open: boolean, details: Details) => {
    const {event} = details;
    const movesToNotice = event instanceof FocusEvent && isInNotices(event.relatedTarget);
    if (!open && (movesToNotice || event.composedPath().some(isInNotices))) details.cancel();
    else onOpenChange(open, details);
  };
}
