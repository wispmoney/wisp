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
  /** Names the form in the breadcrumb after its section. */
  title: string;
  content: ReactNode;
};

type OpenForm = SettingsFormEntry & {
  /** What opened the form, which takes focus back when it closes. */
  opener: HTMLElement;
};

export type SettingsForms = {
  open: (form: SettingsFormEntry, opener: HTMLElement) => void;
  /** Closes the form that calls it; one that already closed leaves a newer form open. */
  close: () => void;
  /** While held, nothing leaves the form or Settings: Back, ×, Escape, clicking outside and the section list. */
  hold: (held: boolean) => void;
};

export const FormsContext = createContext<SettingsForms | null>(null);

/** Opens a form in place of the section's content, with Back and a breadcrumb (section › form). */
export function useSettingsForm() {
  const forms = useContext(FormsContext);
  if (!forms) throw new Error('useSettingsForm must be used inside a Settings section');
  return forms;
}

/** The open form, if any, for the section that holds it. */
export function useSettingsForms() {
  const [form, setForm] = useState<OpenForm>();
  const [held, setHeld] = useState(false);
  // Read when Escape or a click outside arrives, which can be before a hold's render reaches the dialog.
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
