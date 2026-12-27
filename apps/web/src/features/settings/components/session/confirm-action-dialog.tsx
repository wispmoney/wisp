import {type MouseEvent, type ReactNode, useEffect, useRef, useState} from 'react';

import {Dialog} from '@/components/core/dialog';
import {notice} from '@/components/core/notice';
import {wasToasted} from '@/utils/api';

type ConfirmActionDialogProps = {
  trigger: (open: (event: MouseEvent<HTMLElement>) => void) => ReactNode;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  isPending: boolean;
  onConfirm: () => Promise<unknown>;
  failureMessage: string;
};

export function ConfirmActionDialog({
  trigger,
  title,
  description,
  confirmLabel,
  pendingLabel,
  isPending,
  onConfirm,
  failureMessage,
}: ConfirmActionDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const openRef = useRef(false);
  useEffect(() => {
    openRef.current = isOpen;
    return () => {
      openRef.current = false;
    };
  }, [isOpen]);

  const changeOpen = (nextOpen: boolean) => {
    setIsOpen(nextOpen);
    if (nextOpen) setFailed(false);
  };

  const confirm = async () => {
    setFailed(false);
    try {
      await onConfirm();
      changeOpen(false);
    } catch (error) {
      if (wasToasted(error)) return;
      if (openRef.current) setFailed(true);
      else notice.failure(failureMessage);
    }
  };

  return (
    <>
      {trigger((event) => {
        setOpener(event.currentTarget);
        changeOpen(true);
      })}
      <Dialog
        negative
        open={isOpen}
        onOpenChange={changeOpen}
        title={title}
        detail={description}
        confirm={confirmLabel}
        busy={isPending}
        busyLabel={pendingLabel}
        cancelWhileBusy='Close'
        failure={{text: failed ? failureMessage : undefined, room: [failureMessage]}}
        onConfirm={() => void confirm()}
        returnTo={() => opener}
      />
    </>
  );
}
