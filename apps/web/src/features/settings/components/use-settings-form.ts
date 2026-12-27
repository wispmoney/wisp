import {useNavigate, useRouter, useSearch} from '@tanstack/react-router';
import {createContext, useCallback, useContext, useMemo, useRef, useState} from 'react';

import {useMounted} from '@/hooks/use-mounted';

import type {OpenedForm} from '../utils/settings-search';

export type SettingsForms = {
  open: (form: OpenedForm, opener: HTMLElement) => void;
  close: () => void;
  hold: (held: boolean) => void;
};

export const FormsContext = createContext<SettingsForms | null>(null);

export function useSettingsForm() {
  const forms = useContext(FormsContext);
  if (!forms) throw new Error('useSettingsForm must be used inside Settings');
  const mounted = useMounted();
  return useMemo(
    () => ({
      ...forms,
      close: () => {
        if (mounted.current) forms.close();
      },
    }),
    [forms, mounted],
  );
}

export function useSettingsForms() {
  const router = useRouter();
  const navigate = useNavigate();
  const search = useSearch({from: '/settings'});
  const [held, setHeld] = useState(false);
  const heldNow = useRef(false);
  const opener = useRef<HTMLElement | null>(null);

  const hold = useCallback((value: boolean) => {
    heldNow.current = value;
    setHeld(value);
  }, []);
  const isHeld = useCallback(() => heldNow.current, []);

  const open = useCallback(
    (form: OpenedForm, from: HTMLElement) => {
      const replace = router.state.location.search.form !== undefined;
      if (!replace) opener.current = from;
      void navigate({
        to: '.',
        search: form,
        state: ({settings, ...previous}) => ({
          ...previous,
          settings: settings && {...settings, afterSection: replace ? settings.afterSection : true},
        }),
        replace,
        resetScroll: false,
      });
    },
    [navigate, router],
  );

  const closing = useRef<string | null>(null);
  const close = useCallback(() => {
    const {search: shown, state} = router.state.location;
    const entry = `${state.__TSR_key}`;
    if (shown.form === undefined || closing.current === entry) return;
    closing.current = entry;
    if (state.settings?.afterSection) return router.history.back();
    void navigate({to: '.', search: {}, state: true, replace: true, resetScroll: false});
  }, [navigate, router]);

  const forms = useMemo(() => ({open, close, hold}), [open, close, hold]);
  return {search, forms, opener, held, isHeld};
}
