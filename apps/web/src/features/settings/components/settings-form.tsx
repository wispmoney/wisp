import {type ReactNode, useEffect, useRef} from 'react';

import {FormsContext, type SettingsForms, type useSettingsForms} from './use-settings-form';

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

export function SettingsFormActions({children}: {children: ReactNode}) {
  return (
    <div className='flex flex-col gap-2 pt-1 md:flex-row-reverse md:justify-start'>{children}</div>
  );
}
