import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

export type SettingsFormEntry = {
  title: string;
  content: ReactNode;
};

type OpenForm = SettingsFormEntry & {
  opener: HTMLElement;
};

export type SettingsForms = {
  open: (form: SettingsFormEntry, opener: HTMLElement) => void;
  close: () => void;
  hold: (held: boolean) => void;
};

export const FormsContext = createContext<SettingsForms | null>(null);

export function useSettingsForm() {
  const forms = useContext(FormsContext);
  if (!forms) throw new Error('useSettingsForm must be used inside a Settings section');
  return forms;
}

export function useSettingsForms() {
  const [form, setForm] = useState<OpenForm>();
  const [held, setHeld] = useState(false);
  const heldNow = useRef(false);
  const hold = useCallback((value: boolean) => {
    heldNow.current = value;
    setHeld(value);
  }, []);
  const isHeld = useCallback(() => heldNow.current, []);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (form || !returnFocus.current) return;
    if (returnFocus.current.isConnected) returnFocus.current.focus();
    returnFocus.current = null;
  }, [form]);

  const open = (entry: SettingsFormEntry, opener: HTMLElement) => setForm({...entry, opener});
  const closeForm = (closing: OpenForm) =>
    setForm((current) => {
      if (current !== closing) return current;
      returnFocus.current = closing.opener;
      return undefined;
    });

  return {form, open, closeForm, held, hold, isHeld};
}
