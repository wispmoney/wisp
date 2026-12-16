import {type ReactNode, useEffect, useRef} from 'react';

import {FormsContext, type SettingsForms, type useSettingsForms} from './use-settings-form';

/**
 * The section's content, replaced by its open form. The content stays mounted underneath, hidden, so what it loaded
 * and the row that opened the form are still there on the way back.
 */
export function SettingsSectionWithForms({
  forms: {form, open, closeForm, hold},
  children,
}: {
  forms: ReturnType<typeof useSettingsForms>;
  children: ReactNode;
}) {
  const sectionForms: SettingsForms = {open, close: () => form && closeForm(form), hold};
  return (
    <FormsContext.Provider value={sectionForms}>
      <div hidden={form !== undefined}>{children}</div>
      {form && (
        <FormsContext.Provider value={{open, close: () => closeForm(form), hold}}>
          <FormSection key={form.title}>{form.content}</FormSection>
        </FormsContext.Provider>
      )}
    </FormsContext.Provider>
  );
}

/** Takes focus when no field in it does, since what opened the form is hidden now. */
function FormSection({children}: {children: ReactNode}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!ref.current?.matches(':focus-within')) ref.current?.focus({preventScroll: true});
  }, []);
  return (
    <section ref={ref} tabIndex={-1} aria-labelledby='settings-form-title' className='outline-none'>
      {children}
    </section>
  );
}

/**
 * A form's buttons, given main action first: on the right with the main action last, like a dialog's footer, or
 * stacked full width on phones with the main action on top.
 */
export function SettingsFormActions({children}: {children: ReactNode}) {
  return (
    <div className='flex flex-col gap-2 pt-1 md:flex-row-reverse md:justify-start'>{children}</div>
  );
}
