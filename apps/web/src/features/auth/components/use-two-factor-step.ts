import {useNavigate, useRouter, useRouterState} from '@tanstack/react-router';
import {useState} from 'react';

declare module '@tanstack/react-router' {
  interface HistoryState {
    twoFactorStep?: string;
  }
}

export function useTwoFactorStep() {
  const router = useRouter();
  const navigate = useNavigate();
  const [opened, setOpened] = useState<string>();
  const [finishing, setFinishing] = useState(false);
  const atStep = useRouterState({select: ({location}) => location.state.twoFactorStep});
  const isOpen = () =>
    opened !== undefined && router.history.location.state.twoFactorStep === opened;

  return {
    shown: finishing || (opened !== undefined && atStep === opened),
    isOpen,
    open: () => {
      const step = crypto.randomUUID();
      setOpened(step);
      void navigate({
        to: '.',
        search: true,
        resetScroll: false,
        state: (state) => ({...state, twoFactorStep: step}),
      });
    },
    forget: () => setOpened(undefined),
    back: () => router.history.back(),
    finish: async () => {
      if (!isOpen()) return;
      setFinishing(true);
      const left = new Promise((resolve) =>
        window.addEventListener('popstate', resolve, {once: true}),
      );
      router.history.back();
      await left;
    },
  };
}
