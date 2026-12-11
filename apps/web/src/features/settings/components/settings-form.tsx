import {ChevronLeft, ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/ui/button';

import {FormsContext, type SettingsForms, type useSettingsForms} from './use-settings-form';

/**
 * The section's content, replaced by its open form. The content stays mounted underneath, hidden, so what it loaded
 * and the row that opened the form are still there on the way back.
 */
export function SettingsSectionWithForms({
  section,
  forms: {form, open, closeForm, held, hold},
  children,
}: {
  section: string;
  forms: ReturnType<typeof useSettingsForms>;
  children: ReactNode;
}) {
  const sectionForms: SettingsForms = {open, close: () => form && closeForm(form), hold};
  return (
    <FormsContext.Provider value={sectionForms}>
      <div hidden={form !== undefined}>{children}</div>
      {form && (
        <FormsContext.Provider value={{open, close: () => closeForm(form), hold}}>
          <section aria-labelledby='settings-form-title'>
            <nav
              aria-label='Breadcrumb'
              className='mb-4 flex min-h-8 items-center gap-1 text-body-small text-muted-foreground'
            >
              <Button
                variant='ghost'
                size='icon'
                aria-label={`Back to ${section}`}
                className='-ml-2 max-md:hidden'
                disabled={held}
                onClick={() => closeForm(form)}
              >
                <ChevronLeft />
              </Button>
              <span className='shrink-0'>{section}</span>
              <ChevronRight aria-hidden='true' className='size-3.5 shrink-0' />
              <h3
                id='settings-form-title'
                className='min-w-0 text-body font-medium text-foreground'
              >
                {form.title}
              </h3>
            </nav>
            {form.content}
          </section>
        </FormsContext.Provider>
      )}
    </FormsContext.Provider>
  );
}

/** A form's buttons, main action first: in a row, or stacked full width on phones. */
export function SettingsFormActions({children}: {children: ReactNode}) {
  return (
    <div className='flex gap-2 pt-1 max-md:flex-col pointer-coarse:[&>button]:h-11'>{children}</div>
  );
}
