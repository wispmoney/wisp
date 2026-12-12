import type {ReactNode} from 'react';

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
          <section aria-labelledby='settings-form-title'>{form.content}</section>
        </FormsContext.Provider>
      )}
    </FormsContext.Provider>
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
