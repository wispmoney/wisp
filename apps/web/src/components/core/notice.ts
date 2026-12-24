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

type Raise = (title: string, options?: NoticeOptions) => string;

const raise =
  (kind: NoticeKind): Raise =>
  (title, {id, description, action, stays = false} = {}) =>
    noticeManager.add({
      id,
      title,
      description,
      type: kind === 'waiting' ? 'loading' : undefined,
      timeout: 0,
      data: {kind, action, stays, raised: ++raised},
    });

export const notice = Object.assign(raise('plain'), {
  failure: raise('failure'),
  warning: raise('warning'),
  waiting: raise('waiting'),
  close: (id: string) => noticeManager.close(id),
});

const isInNotices = (place: EventTarget | null) =>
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
