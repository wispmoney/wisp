import {Toast} from '@base-ui/react/toast';

import {withoutAccountNumbers} from '@/utils/account-numbers';
import {onAmountsHidden} from '@/utils/hidden-amounts';

type NoticeKind = 'plain' | 'failure' | 'warning' | 'waiting';

export type NoticeAction = {label: string; run: () => unknown};

type NoticeOptions = {
  id?: string;
  description?: string;
  action?: NoticeAction;
  stays?: boolean;
  outlivesSession?: boolean;
};

export type NoticeData = {
  kind: NoticeKind;
  action: NoticeAction | undefined;
  stays: boolean;
  raised: number;
};

export const noticeManager = Toast.createToastManager<NoticeData>();

let raised = 0;
const live = new Map<string, {text: string; raised: number; outlivesSession: boolean}>();

const copyOf = (text: string) => [...live].find(([, notice]) => notice.text === text)?.[0];

type Raise = (title: string, options?: NoticeOptions) => string;

const raise =
  (kind: NoticeKind): Raise =>
  (said, {id, description: more, action, stays = false, outlivesSession = false} = {}) => {
    const title = withoutAccountNumbers(said);
    const description = more && withoutAccountNumbers(more);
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
    live.set(raisedId, {text, raised, outlivesSession});
    return raisedId;
  };

export const isReplaced = (id: string, since: number) => live.get(id)?.raised !== since;

export const notice = Object.assign(raise('plain'), {
  failure: raise('failure'),
  warning: raise('warning'),
  waiting: raise('waiting'),
  close: (id: string) => noticeManager.close(id),
  endSession: () => {
    for (const [id, {outlivesSession}] of live) if (!outlivesSession) noticeManager.close(id);
  },
});

onAmountsHidden(() => {
  for (const id of live.keys()) noticeManager.close(id);
});

export const isInNotices = (place: EventTarget | null) =>
  place instanceof Element && place.closest('[data-notices]') !== null;

const pressesOnNotices = new WeakSet<Event>();

export const rememberPress = ({nativeEvent}: {nativeEvent: Event}) =>
  void pressesOnNotices.add(nativeEvent);

// Radix: on a touch screen, reports a press outside a dialog at the next click, when the pressed notice may be gone.
export function keepOpenForNotices(event: KeyboardEvent | CustomEvent<{originalEvent: Event}>) {
  const cause = event instanceof CustomEvent ? event.detail.originalEvent : event;
  if (pressesOnNotices.has(cause) || isInNotices(event.target)) event.preventDefault();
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
